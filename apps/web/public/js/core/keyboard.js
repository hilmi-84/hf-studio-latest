import { matchToolShortcut } from '/packages/shared/src/index.js';

const NUDGE_KEYS = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

const ARROW_NAV_ROLES = new Set([
  'dialog',
  'alertdialog',
  'menu',
  'menubar',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'listbox',
  'option',
  'combobox',
  'tablist',
  'tab',
  'tree',
  'treeitem',
  'radiogroup',
  'radio',
  'slider',
  'spinbutton',
  'separator',
  'toolbar',
]);

const ARROW_NAV_SELECTOR = [
  'dialog[open]',
  '[aria-modal="true"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="menubar"]',
  '[role="listbox"]',
  '[role="combobox"]',
  '[role="tablist"]',
  '[role="tree"]',
  '[role="radiogroup"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="separator"]',
].join(', ');

const OPEN_OVERLAY_SELECTOR = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '.hf-fig-modal-backdrop',
  '[role="menu"]',
  'dialog[open]',
].join(', ');

export function initKeyboardShortcuts({ state, bus }) {
  function isTypingTarget(target) {
    if (!target) return false;
    const tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
      return true;
    }
    if (typeof target.closest === 'function' && target.closest('[contenteditable="true"], [contenteditable=""]')) {
      return true;
    }
    return false;
  }

  function isElementVisible(el) {
    let cur = el;
    while (cur) {
      if (cur.hidden) return false;
      if (typeof cur.hasAttribute === 'function' && cur.hasAttribute('hidden')) return false;
      if (typeof cur.getAttribute === 'function' && cur.getAttribute('aria-hidden') === 'true') return false;
      cur = cur.parentElement || null;
    }
    return true;
  }

  function isArrowNavigationTarget(target) {
    if (!target) return false;
    const role = typeof target.getAttribute === 'function'
      ? String(target.getAttribute('role') || '').toLowerCase()
      : '';
    if (role && ARROW_NAV_ROLES.has(role)) {
      return true;
    }
    const expanded = typeof target.getAttribute === 'function'
      ? target.getAttribute('aria-expanded')
      : null;
    const hasPopup = typeof target.getAttribute === 'function'
      ? target.getAttribute('aria-haspopup')
      : null;
    if (hasPopup && expanded === 'true') {
      return true;
    }
    if (typeof target.closest === 'function') {
      const container = target.closest(ARROW_NAV_SELECTOR);
      if (container && isElementVisible(container)) {
        return true;
      }
    }
    return false;
  }

  function hasOpenOverlayUI() {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') {
      return false;
    }
    const candidates = document.querySelectorAll(OPEN_OVERLAY_SELECTOR);
    for (let i = 0; i < candidates.length; i += 1) {
      if (isElementVisible(candidates[i])) {
        return true;
      }
    }
    return false;
  }

  window.addEventListener('keydown', (event) => {
    if (state.prototypePreviewOpen) {
      if (event.key === 'Escape') {
        event.preventDefault();
        bus.emit('prototype:preview-close');
      }
      return;
    }

    if (state.shareDialogOpen) {
      if (event.key === 'Escape') {
        event.preventDefault();
        bus.emit('share:close');
      }
      return;
    }

    if (state.textEditor?.isEditing?.() || event.target?.dataset?.textEditorInput !== undefined) {
      return;
    }

    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    if (isTypingTarget(event.target) || isTypingTarget(activeEl)) {
      if (event.key === 'Escape') {
        event.target?.blur?.();
        if (isTypingTarget(activeEl)) activeEl?.blur?.();
      }
      return;
    }

    const hasModifier = event.ctrlKey || event.metaKey;

    if (event.code === 'Space' && !event.repeat && !state.isSpacePanning) {
      event.preventDefault();
      state.isSpacePanning = true;
      state.previousToolBeforeSpace = state.activeTool;
      bus.emit('pan:space-toggle', { active: true });
      return;
    }

    if (state.imageCropApi?.isActive?.()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        state.imageCropApi.cancel();
        return;
      }
      if (event.key === 'Enter' && !hasModifier && !event.altKey) {
        event.preventDefault();
        state.imageCropApi.apply();
        return;
      }
      // Allow zoom shortcuts while cropping, block destructive/nudge/tool shortcuts
      if (hasModifier && (event.key === '=' || event.key === '+' || event.key === '-' || event.key === '0')) {
        // fall through to zoom handlers
      } else {
        return;
      }
    }

    if (event.key === 'Escape') {
      if (state.prototypeOverlay?.cancelDrag?.()) {
        event.preventDefault();
        return;
      }
      if (state.penDraftApi?.isActive?.()) {
        event.preventDefault();
        state.penDraftApi.cancel();
        return;
      }
      if (state.vectorEditApi?.isEditing?.()) {
        event.preventDefault();
        state.vectorEditApi.exit();
        return;
      }
      if (state.selectionEngine && (state.selectionEngine.isTransforming() || state.selectionEngine.getSelectionMode() !== 'idle')) {
        state.selectionEngine.cancelTransform();
      }
      if (state.selectedConnectionSource === 'canvas-noodle') {
        state.selectedConnectionSource = null;
        bus.emit('prototype:selection-changed', { interactionId: state.selectedInteractionId });
      }
      bus.emit('overlay:close-all');
      return;
    }

    if (event.key === 'Enter' && !hasModifier && !event.altKey) {
      if (state.penDraftApi?.isActive?.()) {
        event.preventDefault();
        state.penDraftApi.commit();
        return;
      }
      if (state.vectorEditApi?.isEditing?.()) {
        event.preventDefault();
        state.vectorEditApi.exit();
        return;
      }
    }

    if (hasModifier && (event.key === '=' || event.key === '+')) {
      event.preventDefault();
      bus.emit('zoom:step', { direction: 1 });
      return;
    }

    if (hasModifier && event.key === '-') {
      event.preventDefault();
      bus.emit('zoom:step', { direction: -1 });
      return;
    }

    if (hasModifier && event.key === '0') {
      event.preventDefault();
      bus.emit('zoom:set', { zoom: 1 });
      return;
    }

    if (hasModifier && event.key === '\\') {
      event.preventDefault();
      bus.emit('workspace:toggle-collapse');
      return;
    }

    if (!hasModifier && event.shiftKey && event.key === '1') {
      event.preventDefault();
      bus.emit('zoom:fit');
      return;
    }

    if (!hasModifier && event.shiftKey && event.key === '0') {
      event.preventDefault();
      bus.emit('zoom:set', { zoom: 1 });
      return;
    }

    const keyLower = typeof event.key === 'string' ? event.key.toLowerCase() : '';

    if (state.isReadOnly || state.activeBottomMode === 'dev') {
      if (hasModifier && !event.altKey && !event.shiftKey && keyLower === 'c') {
        if (state.selectionEngine && state.selectionEngine.getCount() > 0) {
          event.preventDefault();
          bus.emit('clipboard:copy', { ids: state.selectionEngine.getSelectedNodeIds() });
        }
        return;
      }
      if (!hasModifier && !event.altKey) {
        const matchedTool = matchToolShortcut(event.key, { shiftKey: event.shiftKey });
        if (matchedTool && (matchedTool.id === 'move' || matchedTool.id === 'hand')) {
          event.preventDefault();
          bus.emit('tool:select', { tool: matchedTool.id });
        }
      }
      return;
    }

    if (hasModifier && !event.altKey && keyLower === 'z') {
      event.preventDefault();
      bus.emit(event.shiftKey ? 'history:redo' : 'history:undo');
      return;
    }

    if (hasModifier && !event.altKey && !event.shiftKey && keyLower === 'y') {
      event.preventDefault();
      bus.emit('history:redo');
      return;
    }

    if (hasModifier && !event.altKey && !event.shiftKey && keyLower === 's') {
      event.preventDefault();
      bus.emit('autosave:flush');
      return;
    }

    if (hasModifier && event.altKey && !event.shiftKey && keyLower === 'k') {
      if (state.selectionEngine && state.selectionEngine.getCount() > 0) {
        event.preventDefault();
        bus.emit('component:create', { nodeIds: state.selectionEngine.getSelectedNodeIds() });
      }
      return;
    }

    if (hasModifier && event.altKey && !event.shiftKey && keyLower === 'b') {
      const primary = state.selectionEngine?.getPrimarySelectedNode?.();
      if (primary && primary.type === 'INSTANCE') {
        event.preventDefault();
        bus.emit('component:detach', { id: primary.id });
      }
      return;
    }

    if (hasModifier && !event.altKey && !event.shiftKey && keyLower === 'c') {
      if (state.selectionEngine && state.selectionEngine.getCount() > 0) {
        event.preventDefault();
        bus.emit('clipboard:copy', { ids: state.selectionEngine.getSelectedNodeIds() });
      }
      return;
    }

    if (hasModifier && !event.altKey && !event.shiftKey && keyLower === 'v') {
      const supportsNativePasteEvent = typeof window !== 'undefined' && typeof window.ClipboardEvent === 'function';
      if (supportsNativePasteEvent) {
        // Let the browser emit the native `paste` ClipboardEvent so clipboard.js inspects external images vs internal clipboard.
        return;
      }
      event.preventDefault();
      bus.emit('clipboard:paste', {
        targetPosition: state.lastCanvasCursorDocPoint ? { ...state.lastCanvasCursorDocPoint } : null,
        source: 'keyboard',
      });
      return;
    }

    if (hasModifier && !event.altKey && !event.shiftKey && keyLower === 'd') {
      if (state.selectionEngine && state.selectionEngine.getCount() > 0) {
        event.preventDefault();
        bus.emit('layer:duplicate', { ids: state.selectionEngine.getSelectedNodeIds() });
      }
      return;
    }

    if (!hasModifier && event.key === 'F2') {
      if (state.selectionEngine && state.selectionEngine.getCount() > 0) {
        event.preventDefault();
        bus.emit('layer:rename-request', { id: state.selectionEngine.getPrimarySelectedNodeId() });
      }
      return;
    }

    if (!hasModifier && (event.key === 'Delete' || event.key === 'Backspace')) {
      if (state.vectorEditApi?.isEditing?.() && state.selectedAnchor) {
        event.preventDefault();
        state.vectorEditApi.deleteSelectedAnchor();
        return;
      }
      if (state.activeEditorMode === 'prototype'
          && state.selectedConnectionSource === 'canvas-noodle'
          && state.selectedInteractionId) {
        event.preventDefault();
        bus.emit('prototype:delete-selected', { interactionId: state.selectedInteractionId });
        return;
      }
      if (state.selectionEngine && state.selectionEngine.getCount() > 0) {
        event.preventDefault();
        bus.emit('layer:delete', { ids: state.selectionEngine.getSelectedNodeIds() });
      }
      return;
    }

    // Keyboard nudge: Arrow = 1 document unit, Shift+Arrow = 10 document units.
    if (!hasModifier && !event.altKey && event.key in NUDGE_KEYS) {
      if (
        event.defaultPrevented
        || state.isSpacePanning
        || state.selectionEngine?.isTransforming?.()
        || isArrowNavigationTarget(event.target)
        || isArrowNavigationTarget(activeEl)
        || hasOpenOverlayUI()
      ) {
        return;
      }
      if (state.selectionEngine && state.selectionEngine.getCount() > 0) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const dir = NUDGE_KEYS[event.key];
        state.selectionEngine.nudge(dir.x * step, dir.y * step);
      }
      return;
    }

    if (!hasModifier && !event.altKey) {
      const matchedTool = matchToolShortcut(event.key, { shiftKey: event.shiftKey });
      if (matchedTool) {
        event.preventDefault();
        bus.emit('tool:select', { tool: matchedTool.id });
      }
    }
  });

  window.addEventListener('keyup', (event) => {
    if (event.code === 'Space' && state.isSpacePanning) {
      state.isSpacePanning = false;
      bus.emit('pan:space-toggle', { active: false });
    }
  });
}
