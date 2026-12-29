import { syncCustomSelect } from './dropdown.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function normalizeHex(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return `#${cleaned.split('').map((c) => c + c).join('').toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  return null;
}

function getActivePage(state) {
  const doc = state.engine?.getDocument?.(state.documentId);
  return doc?.activePageId ? state.engine.getPage(doc.activePageId) : null;
}

/**
 * Pure DI-friendly controller for Stage 14/14.1 Component System UI:
 * - Selection-header Create Component action
 * - Right Inspector Component / Instance section (metadata, overrides, reset, detach, safe delete via UI3 modal)
 * - Event bus listeners for context menu and keyboard shortcuts
 */
export function initComponentInspector({ state, bus, componentOps }) {
  if (!componentOps) return null;

  const inspectorRoot = document.querySelector('[data-component-inspector]');
  const componentSection = inspectorRoot?.closest?.('[data-section-id="component"]')
    || document.querySelector('[data-section-id="component"]');
  const componentSectionTitle = componentSection?.querySelector?.('.panel-section-title') || null;
  const headerCreateBtn = document.querySelector('[data-action="comp-create-header"]');

  const mainBlock = inspectorRoot?.querySelector('[data-comp-state="main"]') || null;
  const instBlock = inspectorRoot?.querySelector('[data-comp-state="instance"]') || null;

  const instCountEl = inspectorRoot?.querySelector('[data-comp-instance-count]') || null;
  const compIdEl = inspectorRoot?.querySelector('[data-comp-id-display]') || null;
  const descInput = inspectorRoot?.querySelector('[data-comp-description-input]') || null;

  const mainNameEl = inspectorRoot?.querySelector('[data-comp-main-name]') || null;
  const overrideCountEl = inspectorRoot?.querySelector('[data-comp-override-count]') || null;
  const missingNoteEl = inspectorRoot?.querySelector('[data-comp-missing-note]') || null;
  const resetAllBtn = inspectorRoot?.querySelector('[data-action="comp-reset-all"]') || null;

  const innerBlock = inspectorRoot?.querySelector('[data-comp-inner-block]') || null;
  const targetSelect = inspectorRoot?.querySelector('[data-comp-target-select]') || null;
  const ovrEditor = inspectorRoot?.querySelector('[data-comp-override-editor]') || null;
  const ovrNameInput = inspectorRoot?.querySelector('[data-comp-ovr-name]') || null;
  const ovrTextRow = inspectorRoot?.querySelector('[data-comp-ovr-text-row]') || null;
  const ovrTextInput = inspectorRoot?.querySelector('[data-comp-ovr-text]') || null;
  const ovrFillInput = inspectorRoot?.querySelector('[data-comp-ovr-fill]') || null;
  const ovrOpacityInput = inspectorRoot?.querySelector('[data-comp-ovr-opacity]') || null;

  const activeListBlock = inspectorRoot?.querySelector('[data-comp-active-list]') || null;
  const chipsContainer = inspectorRoot?.querySelector('[data-comp-override-chips]') || null;

  let activeInstanceId = null;
  let activeTargetPath = '';

  function notifyError(err) {
    const msg = err?.message || 'Component action failed.';
    bus.emit('toast:show', { message: msg });
  }

  function emitStructure(action, extra = {}) {
    state.selectionEngine?.sync?.();
    bus.emit('layer:structure-changed', { action, ...extra });
    syncAll();
  }

  function handleCreateComponent(nodeIds) {
    if (state.isReadOnly) return;
    try {
      const ids = Array.isArray(nodeIds) && nodeIds.length > 0
        ? nodeIds
        : (state.selectionEngine?.getSelectedNodeIds?.() || []);
      const result = componentOps.createComponentFromSelection({
        documentEngine: state.engine,
        nodeIds: ids,
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
      });
      if (result?.component?.id) {
        state.expandedIds?.add(result.component.id);
      }
      bus.emit('toast:show', { message: `Component "${result.component.name}" created` });
      emitStructure('create', { id: result.component.id });
    } catch (err) {
      notifyError(err);
    }
  }

  function handleInsertInstance(componentId) {
    if (state.isReadOnly) return;
    const activePage = getActivePage(state);
    if (!activePage) return;
    try {
      const result = componentOps.createInstanceFromComponent({
        documentEngine: state.engine,
        componentId,
        pageId: activePage.id,
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
      });
      bus.emit('toast:show', { message: `Instance "${result.instance.name}" added` });
      emitStructure('create', { id: result.instance.id });
    } catch (err) {
      notifyError(err);
    }
  }

  function handleGoToMain(instanceId) {
    const inst = state.engine.getNode(instanceId || state.selectionEngine?.getPrimarySelectedNodeId?.());
    if (!inst || inst.type !== 'INSTANCE') return;
    const main = state.engine.findMainComponentById(state.documentId, inst.componentId);
    if (!main) {
      bus.emit('toast:show', { message: 'Main component no longer exists' });
      return;
    }
    bus.emit('component:navigate', { pageId: main.pageId, nodeId: main.id });
  }

  function handleDetach(instanceId) {
    if (state.isReadOnly) return;
    const targetId = instanceId || state.selectionEngine?.getPrimarySelectedNodeId?.();
    if (!targetId) return;
    try {
      const result = componentOps.detachInstance({
        documentEngine: state.engine,
        instanceId: targetId,
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
      });
      if (result?.detachedNodeId) {
        state.expandedIds?.add(result.detachedNodeId);
      }
      bus.emit('toast:show', { message: 'Instance detached' });
      emitStructure('create', { id: result.detachedNodeId });
    } catch (err) {
      notifyError(err);
    }
  }

  function handleResetOverrides(instanceId, path = null, keys = null) {
    if (state.isReadOnly) return;
    const targetId = instanceId || state.selectionEngine?.getPrimarySelectedNodeId?.();
    if (!targetId) return;
    try {
      componentOps.resetInstanceOverride({
        documentEngine: state.engine,
        instanceId: targetId,
        path,
        keys,
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
      });
      bus.emit('layer:updated', { id: targetId, field: 'overrides' });
      bus.emit('toast:show', { message: path || keys ? 'Override reset' : 'All overrides reset' });
      syncAll();
    } catch (err) {
      notifyError(err);
    }
  }

  function executeSafeComponentDelete(componentId, mode) {
    const main = state.engine.findMainComponentById(state.documentId, componentId);
    if (!main) return;
    try {
      const result = componentOps.deleteComponentSafely({
        documentEngine: state.engine,
        documentId: state.documentId,
        componentId,
        mode,
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
      });
      state.expandedIds?.delete(main.id);
      if (result.detachedCount > 0) {
        bus.emit('toast:show', {
          message: `Detached ${result.detachedCount} instance${result.detachedCount === 1 ? '' : 's'} & deleted component`,
        });
      } else {
        bus.emit('toast:show', { message: `Component "${main.name}" deleted` });
      }
      emitStructure('delete', { componentId, deletedIds: [main.id], detachedIds: result.detachedIds });
    } catch (err) {
      notifyError(err);
      syncAll();
    }
  }

  function handleDeleteComponentRequest(componentId) {
    if (state.isReadOnly) return;
    const main = state.engine.findMainComponentById(state.documentId, componentId);
    if (!main) return;
    const instances = state.engine.findInstancesOfComponent(state.documentId, componentId);
    if (instances.length === 0) {
      executeSafeComponentDelete(componentId, 'reject');
      return;
    }

    bus.emit('modal:confirm', {
      title: `Delete "${main.name}"?`,
      message: `"${main.name}" is still used by ${instances.length} instance${instances.length === 1 ? '' : 's'}. Deleting it will detach those instances into independent layers so their appearance is preserved.`,
      confirmLabel: 'Detach Instances & Delete',
      cancelLabel: 'Cancel',
      tone: 'danger',
      onConfirm() {
        executeSafeComponentDelete(componentId, 'detach');
      },
      onCancel() {},
    });
  }

  function populateOverrideEditor(inst) {
    if (!ovrEditor || !targetSelect) return;
    const resolved = state.engine.resolveInstanceTree?.(inst.id);
    if (!resolved) {
      ovrEditor.hidden = true;
      return;
    }
    const flat = componentOps.flattenResolvedInstanceChildren(resolved);
    const targetPath = targetSelect.value || '';
    activeTargetPath = targetPath;

    let targetNode = null;
    if (targetPath === '') {
      targetNode = resolved.node;
    } else {
      targetNode = flat.find((f) => f.overridePath === targetPath)?.node || null;
    }
    if (!targetNode) {
      ovrEditor.hidden = true;
      return;
    }

    const ro = Boolean(state.isReadOnly);
    ovrEditor.hidden = false;
    if (ovrNameInput) {
      ovrNameInput.value = targetNode.name || '';
      ovrNameInput.disabled = ro;
    }
    const isText = targetNode.type === 'TEXT';
    if (ovrTextRow) ovrTextRow.hidden = !isText;
    if (ovrTextInput) {
      ovrTextInput.value = isText ? (targetNode.text?.characters ?? targetNode.metadata?.text ?? '') : '';
      ovrTextInput.disabled = ro;
    }
    if (ovrFillInput) {
      const firstFill = Array.isArray(targetNode.fills) ? targetNode.fills[0] : null;
      ovrFillInput.value = firstFill?.color || '';
      ovrFillInput.disabled = ro;
    }
    if (ovrOpacityInput) {
      ovrOpacityInput.value = String(Math.round((targetNode.opacity ?? 1) * 100));
      ovrOpacityInput.disabled = ro;
    }
  }

  function applyOverrideFromEditor() {
    if (state.isReadOnly || !activeInstanceId) return;
    const inst = state.engine.getNode(activeInstanceId);
    if (!inst || inst.type !== 'INSTANCE') return;

    const targetPath = activeTargetPath || null;
    const resolved = state.engine.resolveInstanceTree?.(inst.id);
    const flat = resolved ? componentOps.flattenResolvedInstanceChildren(resolved) : [];
    const targetNode = targetPath
      ? flat.find((f) => f.overridePath === targetPath)?.node
      : resolved?.node;

    const patch = {};
    if (ovrNameInput && ovrNameInput.value.trim()) {
      const nextName = ovrNameInput.value.trim();
      if (!targetNode || nextName !== targetNode.name) {
        patch.name = nextName;
      }
    }
    if (targetNode?.type === 'TEXT' && ovrTextInput) {
      const prevText = targetNode.text?.characters ?? '';
      if (ovrTextInput.value !== prevText) {
        patch.text = { characters: ovrTextInput.value };
      }
    }
    if (ovrFillInput && ovrFillInput.value.trim()) {
      const hex = normalizeHex(ovrFillInput.value.trim());
      if (hex) {
        const curColor = targetNode?.fills?.[0]?.color?.toUpperCase?.() || '';
        if (hex !== curColor) {
          patch.fills = [{ type: 'SOLID', color: hex, visible: true, opacity: targetNode?.fills?.[0]?.opacity ?? 1 }];
        }
      }
    }
    if (ovrOpacityInput && ovrOpacityInput.value !== '') {
      const pct = Number(ovrOpacityInput.value);
      if (Number.isFinite(pct)) {
        const nextOpacity = Math.max(0, Math.min(1, Math.round(pct) / 100));
        if (!targetNode || Math.abs(nextOpacity - (targetNode.opacity ?? 1)) > 0.001) {
          patch.opacity = nextOpacity;
        }
      }
    }

    if (Object.keys(patch).length === 0) return;

    try {
      componentOps.setInstanceOverride({
        documentEngine: state.engine,
        instanceId: activeInstanceId,
        path: targetPath,
        patch,
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
      });
      bus.emit('layer:updated', { id: activeInstanceId, field: 'overrides' });
      bus.emit('toast:show', { message: 'Override applied' });
      syncAll();
    } catch (err) {
      notifyError(err);
    }
  }

  function syncInspector() {
    const ro = Boolean(state.isReadOnly);
    const selectedNodes = state.selectionEngine?.getSelectedNodes?.() || [];
    const primary = selectedNodes[0] || null;
    const isSingleComponent = selectedNodes.length === 1 && primary?.type === 'COMPONENT';
    const isSingleInstance = selectedNodes.length === 1 && primary?.type === 'INSTANCE';
    const showComponentSection = isSingleComponent || isSingleInstance;

    if (componentSection) {
      componentSection.hidden = !showComponentSection;
    }
    if (componentSectionTitle) {
      componentSectionTitle.textContent = isSingleInstance ? 'Instance' : 'Component';
    }
    if (headerCreateBtn) {
      const hideHeaderCreate = ro || selectedNodes.length === 0 || showComponentSection;
      headerCreateBtn.hidden = Boolean(hideHeaderCreate);
      headerCreateBtn.disabled = Boolean(hideHeaderCreate);
    }

    if (!inspectorRoot) return;
    if (mainBlock) mainBlock.hidden = true;
    if (instBlock) instBlock.hidden = true;

    if (!showComponentSection) {
      activeInstanceId = null;
      return;
    }

    if (isSingleComponent) {
      activeInstanceId = null;
      if (mainBlock) mainBlock.hidden = false;
      const instances = state.engine.findInstancesOfComponent(state.documentId, primary.componentId);
      if (instCountEl) instCountEl.textContent = `${instances.length} inst`;
      if (compIdEl) compIdEl.textContent = primary.componentId;
      if (descInput) {
        descInput.disabled = ro;
        if (document.activeElement !== descInput) {
          descInput.value = primary.componentMeta?.description || '';
        }
      }
      for (const actionName of ['comp-insert-instance', 'comp-delete-request']) {
        const btn = inspectorRoot.querySelector(`[data-action="${actionName}"]`);
        if (btn) btn.disabled = ro;
      }
      return;
    }

    if (isSingleInstance) {
      activeInstanceId = primary.id;
      if (instBlock) instBlock.hidden = false;

      const main = state.engine.findMainComponentById(state.documentId, primary.componentId);
      if (mainNameEl) mainNameEl.textContent = main ? main.name : 'Missing component';
      if (missingNoteEl) missingNoteEl.hidden = Boolean(main);

      const ovrCount = componentOps.countInstanceOverrides(primary);
      if (overrideCountEl) overrideCountEl.textContent = `${ovrCount} ovr`;
      if (resetAllBtn) resetAllBtn.disabled = ro || ovrCount === 0;
      for (const actionName of ['comp-detach', 'comp-apply-override', 'comp-reset-target']) {
        const btn = inspectorRoot.querySelector(`[data-action="${actionName}"]`);
        if (btn) btn.disabled = ro;
      }

      const resolved = main ? state.engine.resolveInstanceTree?.(primary.id) : null;
      const flat = resolved ? componentOps.flattenResolvedInstanceChildren(resolved) : [];
      const pathNameMap = new Map(flat.map((item) => [item.overridePath, item.node.name]));

      // Populate target selector for root + inner virtual layers (skip rebuild if unchanged)
      if (innerBlock && targetSelect && main) {
        if (innerBlock.hidden) innerBlock.hidden = false;

        const rootLabel = `Root (${resolved?.node?.name || primary.name})`;
        const targetSig = `${rootLabel}|${flat.map((item) => `${item.overridePath}:${item.depth}:${item.node.name}:${item.node.type}`).join('|')}`;
        const prevValue = targetSelect.value || '';

        if (targetSelect.dataset?.optionsSig !== targetSig) {
          targetSelect.replaceChildren();

          const rootOpt = document.createElement('option');
          rootOpt.value = '';
          rootOpt.textContent = rootLabel;
          targetSelect.appendChild(rootOpt);

          for (const item of flat) {
            const opt = document.createElement('option');
            opt.value = item.overridePath;
            const indent = '  '.repeat(Math.max(0, item.depth - 1));
            opt.textContent = `${indent}${item.node.name} (${item.node.type})`;
            targetSelect.appendChild(opt);
          }

          if (targetSelect.dataset) targetSelect.dataset.optionsSig = targetSig;
          targetSelect.value = (prevValue && flat.some((f) => f.overridePath === prevValue)) ? prevValue : '';
          syncCustomSelect(targetSelect);
        } else {
          const nextValue = (prevValue && flat.some((f) => f.overridePath === prevValue)) ? prevValue : '';
          if (targetSelect.value !== nextValue) {
            targetSelect.value = nextValue;
            syncCustomSelect(targetSelect);
          }
        }
        populateOverrideEditor(primary);
      } else if (innerBlock && !innerBlock.hidden) {
        innerBlock.hidden = true;
      }

      // Reuse active override chips in place with human-readable target names + per-item reset buttons
      if (activeListBlock && chipsContainer) {
        const ovr = primary.overrides || { root: {}, nodes: {} };
        const entries = [];
        for (const key of Object.keys(ovr.root || {})) {
          entries.push({ path: null, key, label: `Root.${key}` });
        }
        for (const [nodePath, patch] of Object.entries(ovr.nodes || {})) {
          const targetName = pathNameMap.get(nodePath) || nodePath.split('/').pop()?.slice(-6) || 'layer';
          for (const key of Object.keys(patch || {})) {
            entries.push({ path: nodePath, key, label: `${targetName}.${key}` });
          }
        }
        const nextHidden = entries.length === 0;
        if (activeListBlock.hidden !== nextHidden) activeListBlock.hidden = nextHidden;

        const existingChips = Array.from(chipsContainer.children || []);
        while (existingChips.length > entries.length) {
          existingChips.pop().remove();
        }

        for (let i = 0; i < entries.length; i += 1) {
          const entry = entries[i];
          let chip = existingChips[i];
          if (!chip) {
            chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'comp-override-chip';
            chip.addEventListener('click', () => {
              if (!state.isReadOnly && chip._overrideTarget) {
                const t = chip._overrideTarget;
                handleResetOverrides(t.instanceId, t.path, [t.key]);
              }
            });
            chipsContainer.appendChild(chip);
          }
          chip._overrideTarget = { instanceId: primary.id, path: entry.path, key: entry.key };
          if (chip.disabled !== ro) chip.disabled = ro;
          const nextTitle = ro ? entry.label : `Reset ${entry.label}`;
          const nextText = ro ? entry.label : `${entry.label} ×`;
          if (chip.title !== nextTitle) chip.title = nextTitle;
          if (chip.textContent !== nextText) chip.textContent = nextText;
        }
      }
    }
  }

  function syncAll() {
    syncInspector();
  }

  headerCreateBtn?.addEventListener('click', () => {
    if (state.isReadOnly || headerCreateBtn.disabled) return;
    handleCreateComponent();
  });

  // Inspector bindings
  inspectorRoot?.addEventListener('click', (event) => {
    const btn = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!btn || btn.disabled) return;
    const action = btn.dataset.action;
    const primary = state.selectionEngine?.getPrimarySelectedNode?.() || null;
    if (state.isReadOnly && action !== 'comp-go-main') return;

    if (action === 'comp-insert-instance' && primary?.type === 'COMPONENT') {
      handleInsertInstance(primary.componentId);
    } else if (action === 'comp-delete-request' && primary?.type === 'COMPONENT') {
      handleDeleteComponentRequest(primary.componentId);
    } else if (action === 'comp-go-main' && primary?.type === 'INSTANCE') {
      handleGoToMain(primary.id);
    } else if (action === 'comp-detach' && primary?.type === 'INSTANCE') {
      handleDetach(primary.id);
    } else if (action === 'comp-reset-all' && primary?.type === 'INSTANCE') {
      handleResetOverrides(primary.id, null, null);
    } else if (action === 'comp-apply-override') {
      applyOverrideFromEditor();
    } else if (action === 'comp-reset-target' && activeInstanceId) {
      handleResetOverrides(activeInstanceId, activeTargetPath || null, null);
    }
  });

  targetSelect?.addEventListener('change', () => {
    if (!activeInstanceId) return;
    const inst = state.engine.getNode(activeInstanceId);
    if (inst) populateOverrideEditor(inst);
  });

  descInput?.addEventListener('change', () => {
    if (state.isReadOnly) return;
    const primary = state.selectionEngine?.getPrimarySelectedNode?.() || null;
    if (!primary || primary.type !== 'COMPONENT') return;
    try {
      componentOps.updateComponentMeta({
        documentEngine: state.engine,
        documentId: state.documentId,
        componentId: primary.componentId,
        patch: { description: descInput.value },
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
      });
    } catch (err) {
      notifyError(err);
    }
  });

  const unsubscribers = [
    bus.on('selection:changed', (payload) => {
      const reason = payload?.reason;
      if (reason === 'move:update' || reason === 'resize:update' || reason === 'rotate:update') {
        return;
      }
      syncInspector();
    }),
    bus.on('selection:select', syncInspector),
    bus.on('layer:structure-changed', syncAll),
    bus.on('layer:updated', syncAll),
    bus.on('history:applied', syncAll),
    bus.on('history:sync-ui', syncAll),
    bus.on('page:changed', syncAll),
    bus.on('component:create', ({ nodeIds } = {}) => handleCreateComponent(nodeIds)),
    bus.on('component:create-instance', ({ componentId } = {}) => {
      if (componentId) handleInsertInstance(componentId);
    }),
    bus.on('component:go-main', ({ id } = {}) => handleGoToMain(id)),
    bus.on('component:reset-overrides', ({ id } = {}) => handleResetOverrides(id, null, null)),
    bus.on('component:detach', ({ id } = {}) => handleDetach(id)),
    bus.on('component:delete', ({ componentId } = {}) => {
      if (componentId) handleDeleteComponentRequest(componentId);
    }),
  ];

  syncAll();

  return {
    syncAll,
    syncInspector,
    destroy() {
      for (const unsub of unsubscribers) {
        if (typeof unsub === 'function') unsub();
      }
    },
  };
}
