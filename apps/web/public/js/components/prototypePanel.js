import {
  HISTORY_COMMAND_TYPES,
  PROTOTYPE_ACTIONS,
  PROTOTYPE_ACTION_OPTIONS,
  PROTOTYPE_DIRECTION_OPTIONS,
  PROTOTYPE_TRANSITION_OPTIONS,
  PROTOTYPE_TRIGGER_OPTIONS,
  addInteractionToNode,
  captureDocumentPatchSnapshot,
  captureNodePatchSnapshots,
  createPrototypeFlow,
  deletePrototypeFlow,
  findEnclosingTopLevelFrame,
  getDocumentFlows,
  getFramePrototypeScroll,
  getNodeInteractions,
  isDirectionalTransition,
  listDocumentFrames,
  listPageScrollTargets,
  recordDocumentPatchIfChanged,
  recordNodePatchIfChanged,
  removeNodeInteraction,
  setFramePrototypeScroll,
  updateNodeInteraction,
  updatePrototypeFlow,
  validateInteractionTarget,
} from '/packages/editor-core/src/index.js';
import { getActivePage, getPrimarySelectedNode } from '../core/state.js';
import { initCustomSelects, syncCustomSelect } from './dropdown.js';

const OVERLAY_POSITIONS = Object.freeze([
  { id: 'center', label: 'Center' },
  { id: 'top_center', label: 'Top center' },
  { id: 'bottom_center', label: 'Bottom center' },
  { id: 'top_left', label: 'Top left' },
  { id: 'top_right', label: 'Top right' },
  { id: 'bottom_left', label: 'Bottom left' },
  { id: 'bottom_right', label: 'Bottom right' },
]);

function makeSelect(options, selectedValue, ariaLabel, className = 'proto-select') {
  const select = document.createElement('select');
  select.className = className;
  select.setAttribute('aria-label', ariaLabel);
  for (const opt of options) {
    const el = document.createElement('option');
    el.value = opt.value;
    el.textContent = opt.label;
    if (String(opt.value) === String(selectedValue ?? '')) {
      el.selected = true;
    }
    select.appendChild(el);
  }
  return select;
}

function makeFieldRow(labelText, controlEl) {
  const label = document.createElement('span');
  label.className = 'proto-field-label';
  label.textContent = labelText;
  return [label, controlEl];
}

function formatInteractionTitle(engine, interaction) {
  const trigLabel = PROTOTYPE_TRIGGER_OPTIONS.find((t) => t.id === interaction.trigger)?.label || interaction.trigger;
  const actLabel = PROTOTYPE_ACTION_OPTIONS.find((a) => a.id === interaction.action)?.label || interaction.action;
  if (
    (interaction.action === PROTOTYPE_ACTIONS.NAVIGATE_TO
      || interaction.action === PROTOTYPE_ACTIONS.OPEN_OVERLAY
      || interaction.action === PROTOTYPE_ACTIONS.SCROLL_TO)
    && interaction.destinationId
  ) {
    const dest = engine?.getNode?.(interaction.destinationId);
    if (dest?.name) {
      return `${trigLabel} → ${actLabel}: ${dest.name}`;
    }
  }
  if (interaction.action === PROTOTYPE_ACTIONS.OPEN_EXTERNAL_LINK && interaction.externalUrl) {
    return `${trigLabel} → ${interaction.externalUrl}`;
  }
  return `${trigLabel} → ${actLabel}`;
}

export function initPrototypePanel({ state, bus, historyOps = null }) {
  const flowsTitleEl = document.querySelector('[data-proto-flows-title]');
  const flowsListEl = document.querySelector('[data-proto-flows-list]');
  const interactionsDividerEl = document.querySelector('[data-proto-interactions-divider]');
  const interactionsSectionEl = document.querySelector('[data-proto-interactions-section]');
  const interactionsListEl = document.querySelector('[data-proto-interactions-list]');
  const selectionLabelEl = document.querySelector('[data-proto-selection-label]');
  const addFlowBtn = document.querySelector('[data-action="proto-add-flow"]');
  const removeFlowBtn = document.querySelector('[data-action="proto-remove-flow"]');
  const addInteractionBtn = document.querySelector('[data-action="proto-add-interaction"]');
  const preferencesDividerEl = document.querySelector('[data-proto-preferences-divider]');
  const preferencesSectionEl = document.querySelector('[data-proto-preferences-section]');
  const scrollSelectEl = document.querySelector('[data-proto-scroll-select]');
  const openFlowDescriptionIds = new Set();

  if (!flowsListEl || !interactionsListEl) return null;

  const captureDocSnap = historyOps?.captureDocumentPatchSnapshot || captureDocumentPatchSnapshot;
  const recordDocPatch = historyOps?.recordDocumentPatchIfChanged || recordDocumentPatchIfChanged;
  const captureNodeSnap = historyOps?.captureNodePatchSnapshots || captureNodePatchSnapshots;
  const recordNodePatch = historyOps?.recordNodePatchIfChanged || recordNodePatchIfChanged;
  const PROTO_CMD_TYPE = historyOps?.HISTORY_COMMAND_TYPES?.PROTOTYPE_CHANGE || HISTORY_COMMAND_TYPES.PROTOTYPE_CHANGE;

  function recordNodeInteractionHistory(nodeId, beforeSnap, description) {
    if (!state.historyManager || !beforeSnap) return;
    const afterSnap = captureNodeSnap(state.engine, [nodeId], ['metadata']);
    const sel = state.selectionEngine?.getSelectedNodeIds?.() || [];
    recordNodePatch({
      historyManager: state.historyManager,
      documentEngine: state.engine,
      type: PROTO_CMD_TYPE,
      description,
      before: beforeSnap,
      after: afterSnap,
      selectionBefore: sel,
      selectionAfter: sel,
      metadata: { prototypeChanged: true },
    });
  }

  function recordDocumentFlowHistory(beforeSnap, description) {
    if (!state.historyManager || !beforeSnap) return;
    const afterSnap = captureDocSnap(state.engine, state.documentId, ['metadata']);
    const sel = state.selectionEngine?.getSelectedNodeIds?.() || [];
    recordDocPatch({
      historyManager: state.historyManager,
      documentEngine: state.engine,
      documentId: state.documentId,
      type: PROTO_CMD_TYPE,
      description,
      before: beforeSnap,
      after: afterSnap,
      selectionBefore: sel,
      selectionAfter: sel,
      metadata: { prototypeChanged: true },
    });
  }

  function markDocChanged(detail = {}) {
    if (state.isReadOnly) return;
    state.autosave?.markDirty?.();
    bus.emit('prototype:changed', detail);
  }

  function syncCardSelection() {
    const cards = interactionsListEl.querySelectorAll('.proto-interaction-card[data-interaction-id]');
    for (const card of cards) {
      const isSelected = Boolean(state.selectedInteractionId && card.dataset.interactionId === state.selectedInteractionId);
      card.classList.toggle('is-selected', isSelected);
      card.setAttribute('aria-selected', String(isSelected));
    }
  }

  function selectInteraction(interactionId, { source = 'panel-card' } = {}) {
    const resolved = interactionId || null;
    const changed = state.selectedInteractionId !== resolved || state.selectedConnectionSource !== source;
    state.selectedInteractionId = resolved;
    state.selectedConnectionSource = resolved ? source : null;
    syncCardSelection();
    if (changed) {
      bus.emit('prototype:selection-changed', {
        interactionId: resolved,
        source,
      });
    }
  }

  function deleteInteractionById(nodeId, interactionId) {
    if (state.isReadOnly || !nodeId || !interactionId) return false;
    const beforeSnap = captureNodeSnap(state.engine, [nodeId], ['metadata']);
    const res = removeNodeInteraction(state.engine, nodeId, interactionId);
    if (!res.ok) {
      bus.emit('toast:show', { message: res.error || 'Could not remove interaction' });
      return false;
    }
    recordNodeInteractionHistory(nodeId, beforeSnap, 'Delete interaction');
    if (state.selectedInteractionId === interactionId) {
      state.selectedInteractionId = res.interactions[0]?.id || null;
      state.selectedConnectionSource = null;
    }
    markDocChanged({ source: 'delete-interaction', nodeId, interactionId });
    return true;
  }

  function deleteSelectedInteraction(explicitInteractionId = null) {
    const targetId = explicitInteractionId || state.selectedInteractionId;
    if (!targetId) return false;
    const selectedNode = getPrimarySelectedNode(state);
    if (selectedNode) {
      const match = getNodeInteractions(selectedNode).find((ix) => ix.id === targetId);
      if (match) {
        return deleteInteractionById(selectedNode.id, targetId);
      }
    }
    // Search document in case interaction belongs to another node
    const doc = state.engine?.getDocument?.(state.documentId);
    for (const pid of doc?.pageIds || []) {
      const flat = state.engine.flattenNodeTree(pid) || [];
      for (const entry of flat) {
        const candidate = entry?.node;
        if (!candidate) continue;
        if (getNodeInteractions(candidate).some((ix) => ix.id === targetId)) {
          return deleteInteractionById(candidate.id, targetId);
        }
      }
    }
    return false;
  }

  function removeFlowById(flowId) {
    if (state.isReadOnly || !flowId) return false;
    const flows = getDocumentFlows(state.engine, state.documentId);
    const flow = flows.find((f) => f.id === flowId);
    if (!flow) return false;
    const beforeSnap = captureDocSnap(state.engine, state.documentId, ['metadata']);
    const res = deletePrototypeFlow(state.engine, state.documentId, flow.id);
    if (res.ok) {
      openFlowDescriptionIds.delete(flow.id);
      recordDocumentFlowHistory(beforeSnap, `Delete flow "${flow.name}"`);
      if (state.selectedFlowId === flow.id) {
        state.selectedFlowId = null;
      }
      markDocChanged({ source: 'delete-flow', flowId: flow.id });
      return true;
    }
    return false;
  }

  function getActiveFrameFlow(flows) {
    const selected = getPrimarySelectedNode(state);
    if (selected) {
      const enclosing = findEnclosingTopLevelFrame(state.engine, selected.id);
      if (enclosing) {
        const match = flows.find((f) => f.startFrameId === enclosing.id);
        if (match) return match;
      }
    }
    return null;
  }

  function makeDescriptionIcon() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon icon-sm');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#ico-description');
    svg.appendChild(use);
    return svg;
  }

  function setElHidden(el, shouldHide) {
    if (!el) return;
    el.hidden = Boolean(shouldHide);
    if (shouldHide) {
      el.setAttribute('hidden', '');
    } else {
      el.removeAttribute('hidden');
    }
  }

  function renderFlows() {
    const ro = Boolean(state.isReadOnly);
    const selectedNode = getPrimarySelectedNode(state);
    const flows = getDocumentFlows(state.engine, state.documentId);
    const frames = listDocumentFrames(state.engine, state.documentId);
    const frameMap = new Map(frames.map((f) => [f.id, f]));

    // Empty selection -> show Figma-style flat overview list of all flows
    if (!selectedNode) {
      if (flowsTitleEl) flowsTitleEl.textContent = 'Flows';
      setElHidden(addFlowBtn, true);
      setElHidden(removeFlowBtn, true);
      if (removeFlowBtn) removeFlowBtn.dataset.flowId = '';

      if (flows.length === 0) {
        openFlowDescriptionIds.clear();
        const empty = document.createElement('div');
        empty.className = 'proto-empty-note proto-empty-note--plain';
        empty.textContent = 'Select a frame to add a flow starting point.';
        flowsListEl.replaceChildren(empty);
        return;
      }

      const frag = document.createDocumentFragment();
      for (const flow of flows) {
        const startFrame = frameMap.get(flow.startFrameId) || null;
        const itemRow = document.createElement('div');
        itemRow.className = `proto-flow-overview-row${startFrame ? '' : ' is-invalid'}`;
        itemRow.dataset.flowId = flow.id;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'proto-flow-list-item';
        btn.textContent = flow.name;
        btn.title = startFrame ? `${flow.name} (${startFrame.name})` : `${flow.name} (Starting frame deleted)`;
        btn.addEventListener('click', () => {
          if (!startFrame) return;
          bus.emit('search:navigate', { pageId: startFrame.pageId, nodeId: startFrame.id });
          if (state.selectionEngine?.select && getPrimarySelectedNode(state)?.id !== startFrame.id) {
            state.selectionEngine.select(startFrame.id);
            bus.emit('selection:changed', { ids: [startFrame.id] });
          }
        });
        itemRow.appendChild(btn);

        if (!startFrame && !ro) {
          const removeOrphan = document.createElement('button');
          removeOrphan.type = 'button';
          removeOrphan.className = 'proto-link-btn is-danger';
          removeOrphan.textContent = 'Remove';
          removeOrphan.addEventListener('click', (event) => {
            event.stopPropagation();
            removeFlowById(flow.id);
          });
          itemRow.appendChild(removeOrphan);
        }

        frag.appendChild(itemRow);
      }
      flowsListEl.replaceChildren(frag);
      return;
    }

    // Selected frame/layer -> show per-frame "Flow starting point"
    const activeFrameFlow = getActiveFrameFlow(flows);
    if (flowsTitleEl) flowsTitleEl.textContent = 'Flow starting point';

    if (addFlowBtn) {
      addFlowBtn.disabled = ro;
      addFlowBtn.setAttribute('aria-disabled', String(ro));
      setElHidden(addFlowBtn, Boolean(activeFrameFlow));
    }
    if (removeFlowBtn) {
      removeFlowBtn.disabled = ro;
      removeFlowBtn.setAttribute('aria-disabled', String(ro));
      setElHidden(removeFlowBtn, !activeFrameFlow);
      removeFlowBtn.dataset.flowId = activeFrameFlow ? activeFrameFlow.id : '';
    }

    if (!activeFrameFlow) {
      flowsListEl.replaceChildren();
      return;
    }

    const frag = document.createDocumentFragment();
    for (const flow of [activeFrameFlow]) {
      const startFrame = frameMap.get(flow.startFrameId) || null;
      const isDescOpen = openFlowDescriptionIds.has(flow.id);
      const hasDesc = Boolean(flow.description && flow.description.trim());
      const card = document.createElement('div');
      card.className = `proto-flow-card${startFrame ? '' : ' is-invalid'}`;
      card.dataset.flowId = flow.id;

      const row = document.createElement('div');
      row.className = 'proto-flow-row';

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'proto-input proto-flow-name-input';
      nameInput.value = flow.name;
      nameInput.maxLength = 80;
      nameInput.disabled = ro;
      nameInput.setAttribute('aria-label', 'Flow name');
      nameInput.addEventListener('change', () => {
        if (state.isReadOnly) return;
        const beforeSnap = captureDocSnap(state.engine, state.documentId, ['metadata']);
        const res = updatePrototypeFlow(state.engine, state.documentId, flow.id, { name: nameInput.value });
        if (res.ok) {
          recordDocumentFlowHistory(beforeSnap, `Rename flow to "${res.flow.name}"`);
          nameInput.value = res.flow.name;
          markDocChanged({ source: 'flow-value-edit', flowId: flow.id });
        } else {
          nameInput.value = flow.name;
          bus.emit('toast:show', { message: res.error || 'Invalid flow name' });
        }
      });

      const frameOpts = [
        ...(startFrame ? [] : [{ value: flow.startFrameId || '', label: 'Missing frame' }]),
        ...frames.map((f) => ({ value: f.id, label: f.name })),
      ];
      const startSelect = makeSelect(frameOpts, flow.startFrameId, 'Flow starting frame', 'proto-select proto-flow-start-select');
      startSelect.disabled = ro;
      startSelect.addEventListener('change', () => {
        if (state.isReadOnly) return;
        const beforeSnap = captureDocSnap(state.engine, state.documentId, ['metadata']);
        const res = updatePrototypeFlow(state.engine, state.documentId, flow.id, {
          startFrameId: startSelect.value,
        });
        if (res.ok) {
          for (const rf of res.replacedFlows || []) {
            openFlowDescriptionIds.delete(rf.id);
          }
          recordDocumentFlowHistory(beforeSnap, `Update flow start frame`);
          markDocChanged({ source: 'flow-start-edit', flowId: flow.id });
        } else {
          bus.emit('toast:show', { message: res.error || 'Invalid start frame' });
          renderFlows();
        }
      });

      const descBtn = document.createElement('button');
      descBtn.type = 'button';
      descBtn.className = `proto-icon-btn proto-flow-desc-btn${isDescOpen || hasDesc ? ' is-active' : ''}`;
      descBtn.title = isDescOpen ? 'Hide flow description' : 'Flow description';
      descBtn.setAttribute('aria-label', `Toggle description for ${flow.name}`);
      descBtn.setAttribute('aria-expanded', String(isDescOpen));
      descBtn.appendChild(makeDescriptionIcon());
      descBtn.addEventListener('mousedown', (event) => {
        event.preventDefault();
      });
      descBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        if (openFlowDescriptionIds.has(flow.id)) {
          openFlowDescriptionIds.delete(flow.id);
        } else {
          openFlowDescriptionIds.add(flow.id);
        }
        renderFlows();
      });

      row.append(nameInput, startSelect, descBtn);
      card.appendChild(row);

      if (isDescOpen) {
        const descWrap = document.createElement('div');
        descWrap.className = 'proto-flow-desc-wrap';
        const descInput = document.createElement('textarea');
        descInput.className = 'proto-flow-desc-input';
        descInput.rows = 2;
        descInput.maxLength = 240;
        descInput.placeholder = 'Add flow description...';
        descInput.value = flow.description || '';
        descInput.disabled = ro;
        descInput.setAttribute('aria-label', 'Flow description');
        descInput.addEventListener('change', () => {
          if (state.isReadOnly) return;
          const beforeSnap = captureDocSnap(state.engine, state.documentId, ['metadata']);
          const res = updatePrototypeFlow(state.engine, state.documentId, flow.id, {
            description: descInput.value,
          });
          if (res.ok) {
            recordDocumentFlowHistory(beforeSnap, `Update flow description`);
            descInput.value = res.flow.description;
            descBtn.classList.toggle('is-active', true);
            markDocChanged({ source: 'flow-desc-edit', flowId: flow.id });
          } else {
            descInput.value = flow.description || '';
            bus.emit('toast:show', { message: res.error || 'Could not update flow description' });
          }
        });
        descWrap.appendChild(descInput);
        card.appendChild(descWrap);
      }

      if (!startFrame) {
        const errRow = document.createElement('div');
        errRow.className = 'proto-flow-error-row';
        const err = document.createElement('span');
        err.className = 'proto-error-text';
        err.textContent = 'Starting frame was deleted.';
        errRow.appendChild(err);
        if (!ro) {
          const removeOrphan = document.createElement('button');
          removeOrphan.type = 'button';
          removeOrphan.className = 'proto-link-btn is-danger';
          removeOrphan.textContent = 'Remove';
          removeOrphan.addEventListener('click', (event) => {
            event.stopPropagation();
            removeFlowById(flow.id);
          });
          errRow.appendChild(removeOrphan);
        }
        card.appendChild(errRow);
      }

      frag.appendChild(card);
    }

    flowsListEl.replaceChildren(frag);
    initCustomSelects({ root: flowsListEl, bus });
  }

  function updateCardVisualStateInPlace(card, nodeId, interactionId) {
    const liveNode = state.engine.getNode(nodeId);
    if (!liveNode || !card || !card.isConnected) return false;
    const liveIx = getNodeInteractions(liveNode).find((item) => item.id === interactionId);
    if (!liveIx) return false;
    const validation = validateInteractionTarget(state.engine, liveNode, liveIx);
    card.classList.toggle('is-invalid', !validation.valid);
    card.classList.toggle('is-selected', state.selectedInteractionId === liveIx.id);
    card.setAttribute('aria-selected', String(state.selectedInteractionId === liveIx.id));

    const titleEl = card.querySelector('.proto-card-title');
    if (titleEl) {
      titleEl.textContent = formatInteractionTitle(state.engine, liveIx);
    }
    let errEl = card.querySelector('.proto-error-text');
    if (!validation.valid) {
      if (!errEl) {
        errEl = document.createElement('div');
        errEl.className = 'proto-error-text';
        card.appendChild(errEl);
      }
      errEl.textContent = validation.reason || 'Invalid or unavailable target.';
    } else if (errEl) {
      errEl.remove();
    }
    return true;
  }

  function renderInteractions() {
    const ro = Boolean(state.isReadOnly);
    const selectedNode = getPrimarySelectedNode(state);
    if (!selectedNode) {
      if (state.selectedInteractionId) {
        state.selectedInteractionId = null;
        state.selectedConnectionSource = null;
      }
      setElHidden(interactionsDividerEl, true);
      setElHidden(interactionsSectionEl, true);
      if (selectionLabelEl) selectionLabelEl.textContent = 'No layer selected';
      if (addInteractionBtn) addInteractionBtn.disabled = true;
      interactionsListEl.replaceChildren();
      return;
    }

    setElHidden(interactionsDividerEl, false);
    setElHidden(interactionsSectionEl, false);

    if (selectionLabelEl) {
      selectionLabelEl.textContent = `${selectedNode.name} (${selectedNode.type.toLowerCase()})`;
    }
    if (addInteractionBtn) addInteractionBtn.disabled = ro;

    const interactions = getNodeInteractions(selectedNode);
    if (interactions.length === 0) {
      if (state.selectedInteractionId) {
        state.selectedInteractionId = null;
        state.selectedConnectionSource = null;
      }
      const empty = document.createElement('div');
      empty.className = 'proto-empty-note';
      empty.textContent = ro
        ? 'No interactions configured on this layer.'
        : 'No interactions on this layer yet. Click + above or drag the + handle on the canvas.';
      interactionsListEl.replaceChildren(empty);
      return;
    }

    // Reconcile selectedInteractionId cleanly if it does not belong to any interaction on the selected node
    if (state.selectedInteractionId && !interactions.some((ix) => ix.id === state.selectedInteractionId)) {
      state.selectedInteractionId = interactions[0].id;
    }

    const activePage = getActivePage(state);
    const allFrames = listDocumentFrames(state.engine, state.documentId);
    const scrollTargets = activePage ? listPageScrollTargets(state.engine, activePage.id) : [];

    const frag = document.createDocumentFragment();
    for (const interaction of interactions) {
      const validation = validateInteractionTarget(state.engine, selectedNode, interaction);
      const isSelected = state.selectedInteractionId === interaction.id;
      const card = document.createElement('div');
      card.className = `proto-interaction-card${isSelected ? ' is-selected' : ''}${validation.valid ? '' : ' is-invalid'}`;
      card.dataset.interactionId = interaction.id;
      card.dataset.nodeId = selectedNode.id;
      card.tabIndex = 0;
      card.setAttribute('role', 'option');
      card.setAttribute('aria-selected', String(isSelected));

      card.addEventListener('click', (event) => {
        if (event.target instanceof Element && event.target.closest('[data-action="proto-remove-interaction"]')) {
          return;
        }
        selectInteraction(interaction.id, { source: 'panel-card' });
      });

      card.addEventListener('keydown', (event) => {
        if (event.target !== card) return;
        if ((event.key === 'Delete' || event.key === 'Backspace') && !state.isReadOnly) {
          event.preventDefault();
          event.stopPropagation();
          deleteInteractionById(selectedNode.id, interaction.id);
        } else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          selectInteraction(interaction.id, { source: 'panel-card' });
        }
      });

      const head = document.createElement('div');
      head.className = 'proto-card-head';
      const title = document.createElement('span');
      title.className = 'proto-card-title';
      title.textContent = formatInteractionTitle(state.engine, interaction);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'proto-icon-btn is-danger';
      removeBtn.dataset.action = 'proto-remove-interaction';
      removeBtn.dataset.interactionId = interaction.id;
      removeBtn.title = 'Remove interaction';
      removeBtn.disabled = ro;
      removeBtn.setAttribute('aria-label', 'Remove interaction');
      removeBtn.textContent = '✕';
      // Prevent blur on focused inputs before click completes so single-click deletion never races DOM rebuilds.
      removeBtn.addEventListener('mousedown', (event) => {
        event.preventDefault();
      });
      removeBtn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        deleteInteractionById(selectedNode.id, interaction.id);
      });
      head.append(title, removeBtn);

      const grid = document.createElement('div');
      grid.className = 'proto-field-grid';

      const applyPatch = (patch, { rebuildPanel = false } = {}) => {
        if (state.isReadOnly) return;
        const liveNode = state.engine.getNode(selectedNode.id);
        const currentIx = liveNode ? getNodeInteractions(liveNode).find((ix) => ix.id === interaction.id) : null;
        if (!liveNode || !currentIx) return;

        const beforeSnap = captureNodeSnap(state.engine, [selectedNode.id], ['metadata']);
        const res = updateNodeInteraction(state.engine, selectedNode.id, interaction.id, patch);
        if (res.ok) {
          recordNodeInteractionHistory(selectedNode.id, beforeSnap, 'Update interaction');
          selectInteraction(interaction.id, { source: 'panel-card' });
          if (rebuildPanel) {
            markDocChanged({ source: 'edit-interaction-structural', nodeId: selectedNode.id, interactionId: interaction.id });
          } else {
            updateCardVisualStateInPlace(card, selectedNode.id, interaction.id);
            markDocChanged({ source: 'edit-interaction-inline', nodeId: selectedNode.id, interactionId: interaction.id });
          }
        } else {
          bus.emit('toast:show', { message: res.error || 'Could not update interaction' });
          renderInteractions();
        }
      };

      const triggerSelect = makeSelect(
        PROTOTYPE_TRIGGER_OPTIONS.map((t) => ({ value: t.id, label: t.label })),
        interaction.trigger,
        'Interaction trigger',
      );
      triggerSelect.disabled = ro;
      triggerSelect.addEventListener('change', () => applyPatch({ trigger: triggerSelect.value }, { rebuildPanel: false }));
      grid.append(...makeFieldRow('Trigger', triggerSelect));

      const actionSelect = makeSelect(
        PROTOTYPE_ACTION_OPTIONS.map((a) => ({ value: a.id, label: a.label })),
        interaction.action,
        'Interaction action',
      );
      actionSelect.disabled = ro;
      actionSelect.addEventListener('change', () => {
        const nextAction = actionSelect.value;
        const patch = { action: nextAction };
        if (nextAction === PROTOTYPE_ACTIONS.BACK || nextAction === PROTOTYPE_ACTIONS.CLOSE_OVERLAY) {
          patch.destinationId = null;
          patch.externalUrl = '';
        } else if (nextAction === PROTOTYPE_ACTIONS.OPEN_EXTERNAL_LINK) {
          patch.destinationId = null;
        }
        applyPatch(patch, { rebuildPanel: true });
      });
      grid.append(...makeFieldRow('Action', actionSelect));

      if (interaction.action === PROTOTYPE_ACTIONS.NAVIGATE_TO || interaction.action === PROTOTYPE_ACTIONS.OPEN_OVERLAY) {
        const destOptions = [
          { value: '', label: 'Select frame...' },
          ...allFrames
            .filter((f) => interaction.action !== PROTOTYPE_ACTIONS.NAVIGATE_TO || f.id !== selectedNode.id)
            .map((f) => ({ value: f.id, label: f.name })),
        ];
        const destSelect = makeSelect(destOptions, interaction.destinationId || '', 'Destination frame');
        destSelect.disabled = ro;
        destSelect.addEventListener('change', () => applyPatch({ destinationId: destSelect.value || null }, { rebuildPanel: false }));
        grid.append(...makeFieldRow('Destination', destSelect));
      }

      if (interaction.action === PROTOTYPE_ACTIONS.SCROLL_TO) {
        const targetOptions = [
          { value: '', label: 'Select target...' },
          ...scrollTargets
            .filter((t) => t.id !== selectedNode.id)
            .map((t) => ({ value: t.id, label: t.name })),
        ];
        const targetSelect = makeSelect(targetOptions, interaction.destinationId || '', 'Scroll target');
        targetSelect.disabled = ro;
        targetSelect.addEventListener('change', () => applyPatch({ destinationId: targetSelect.value || null }, { rebuildPanel: false }));
        grid.append(...makeFieldRow('Target', targetSelect));
      }

      if (interaction.action === PROTOTYPE_ACTIONS.OPEN_OVERLAY) {
        const posSelect = makeSelect(
          OVERLAY_POSITIONS.map((p) => ({ value: p.id, label: p.label })),
          interaction.overlayPosition || 'center',
          'Overlay position',
        );
        posSelect.disabled = ro;
        posSelect.addEventListener('change', () => applyPatch({ overlayPosition: posSelect.value }, { rebuildPanel: false }));
        grid.append(...makeFieldRow('Position', posSelect));
      }

      if (interaction.action === PROTOTYPE_ACTIONS.OPEN_EXTERNAL_LINK) {
        const urlInput = document.createElement('input');
        urlInput.type = 'url';
        urlInput.className = 'proto-input';
        urlInput.placeholder = 'https://example.com';
        urlInput.value = interaction.externalUrl || '';
        urlInput.disabled = ro;
        urlInput.setAttribute('aria-label', 'External URL');
        urlInput.addEventListener('change', () => applyPatch({ externalUrl: urlInput.value.trim() }, { rebuildPanel: false }));
        grid.append(...makeFieldRow('URL', urlInput));
      }

      if (interaction.action === PROTOTYPE_ACTIONS.NAVIGATE_TO || interaction.action === PROTOTYPE_ACTIONS.OPEN_OVERLAY) {
        const currentLiveIx = () => getNodeInteractions(state.engine.getNode(selectedNode.id)).find((i) => i.id === interaction.id) || interaction;
        const transType = interaction.transition?.type || 'dissolve';
        const transSelect = makeSelect(
          PROTOTYPE_TRANSITION_OPTIONS.map((t) => ({ value: t.id, label: t.label })),
          transType,
          'Transition animation',
        );
        transSelect.disabled = ro;
        transSelect.addEventListener('change', () => {
          const live = currentLiveIx();
          const prevWasDirectional = isDirectionalTransition(live.transition?.type);
          const prevWasInstant = (live.transition?.type || 'instant') === 'instant';
          const nextIsDirectional = isDirectionalTransition(transSelect.value);
          const nextIsInstant = transSelect.value === 'instant';
          const needsRebuild = prevWasDirectional !== nextIsDirectional || prevWasInstant !== nextIsInstant;
          applyPatch(
            {
              transition: {
                ...live.transition,
                type: transSelect.value,
              },
            },
            { rebuildPanel: needsRebuild },
          );
        });
        grid.append(...makeFieldRow('Transition', transSelect));

        if (isDirectionalTransition(transType)) {
          const dirSelect = makeSelect(
            PROTOTYPE_DIRECTION_OPTIONS.map((d) => ({ value: d.id, label: d.label })),
            interaction.transition?.direction || 'left',
            'Transition direction',
          );
          dirSelect.disabled = ro;
          dirSelect.addEventListener('change', () => {
            const live = currentLiveIx();
            applyPatch(
              {
                transition: {
                  ...live.transition,
                  direction: dirSelect.value,
                },
              },
              { rebuildPanel: false },
            );
          });
          grid.append(...makeFieldRow('Direction', dirSelect));
        }

        if (transType !== 'instant') {
          const durInput = document.createElement('input');
          durInput.type = 'number';
          durInput.className = 'proto-input';
          durInput.min = '50';
          durInput.max = '2500';
          durInput.step = '50';
          durInput.value = String(interaction.transition?.durationMs ?? 300);
          durInput.disabled = ro;
          durInput.setAttribute('aria-label', 'Transition duration in milliseconds');
          durInput.addEventListener('change', () => {
            const live = currentLiveIx();
            applyPatch(
              {
                transition: {
                  ...live.transition,
                  durationMs: Number(durInput.value) || 300,
                },
              },
              { rebuildPanel: false },
            );
          });
          grid.append(...makeFieldRow('Duration ms', durInput));
        }
      }

      card.append(head, grid);

      if (interaction.action === PROTOTYPE_ACTIONS.OPEN_OVERLAY) {
        const checkLabel = document.createElement('label');
        checkLabel.className = 'proto-checkbox-row';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = interaction.closeOnOutsideClick !== false;
        checkbox.disabled = ro;
        checkbox.addEventListener('change', () => applyPatch({ closeOnOutsideClick: checkbox.checked }, { rebuildPanel: false }));
        const span = document.createElement('span');
        span.textContent = 'Close when clicking outside';
        checkLabel.append(checkbox, span);
        card.appendChild(checkLabel);
      }

      if (!validation.valid) {
        const err = document.createElement('div');
        err.className = 'proto-error-text';
        err.textContent = validation.reason || 'Invalid or unavailable target.';
        card.appendChild(err);
      }

      frag.appendChild(card);
    }

    interactionsListEl.replaceChildren(frag);
    initCustomSelects({ root: interactionsListEl, bus });
    for (const sel of interactionsListEl.querySelectorAll('select.proto-select')) {
      syncCustomSelect(sel);
    }
  }

  function renderPreferences() {
    const selectedNode = getPrimarySelectedNode(state);
    const isFrame = Boolean(selectedNode && selectedNode.type === 'FRAME');
    setElHidden(preferencesDividerEl, !isFrame);
    setElHidden(preferencesSectionEl, !isFrame);
    if (!isFrame || !scrollSelectEl) return;

    const ro = Boolean(state.isReadOnly);
    scrollSelectEl.value = getFramePrototypeScroll(selectedNode);
    scrollSelectEl.disabled = ro;
    scrollSelectEl.setAttribute('aria-disabled', String(ro));
    syncCustomSelect(scrollSelectEl);
  }

  function onScrollPrefChange() {
    if (state.isReadOnly || !scrollSelectEl) return;
    const selectedNode = getPrimarySelectedNode(state);
    if (!selectedNode || selectedNode.type !== 'FRAME') return;
    const beforeSnap = captureNodeSnap(state.engine, [selectedNode.id], ['metadata']);
    const res = setFramePrototypeScroll(state.engine, selectedNode.id, scrollSelectEl.value);
    if (res.ok) {
      recordNodeInteractionHistory(selectedNode.id, beforeSnap, 'Update scroll overflow');
      markDocChanged({ source: 'frame-scroll-pref', nodeId: selectedNode.id, scroll: res.scroll });
    } else {
      bus.emit('toast:show', { message: res.error || 'Could not update scroll overflow' });
      renderPreferences();
    }
  }

  function render() {
    renderFlows();
    renderInteractions();
    renderPreferences();
  }

  function onAddFlowClick() {
    if (state.isReadOnly) return;
    const selected = getPrimarySelectedNode(state);
    const activePage = getActivePage(state);
    const fallbackFrame = activePage
      ? listDocumentFrames(state.engine, state.documentId).find((f) => f.pageId === activePage.id)
      : null;
    const startFrame = selected
      ? (findEnclosingTopLevelFrame(state.engine, selected.id) || fallbackFrame)
      : fallbackFrame;
    if (!startFrame) {
      bus.emit('toast:show', { message: 'Add a top-level frame before creating a flow.' });
      return;
    }
    const beforeSnap = captureDocSnap(state.engine, state.documentId, ['metadata']);
    const res = createPrototypeFlow(state.engine, state.documentId, { startFrameId: startFrame.id });
    if (res.ok) {
      for (const rf of res.replacedFlows || []) {
        openFlowDescriptionIds.delete(rf.id);
      }
      recordDocumentFlowHistory(beforeSnap, `Create flow "${res.flow.name}"`);
      state.selectedFlowId = res.flow.id;
      markDocChanged({ source: 'add-flow', flowId: res.flow.id });
      bus.emit('toast:show', { message: `Created "${res.flow.name}"` });
    } else {
      bus.emit('toast:show', { message: res.error || 'Could not create flow' });
    }
  }

  function onAddInteractionClick() {
    if (state.isReadOnly) return;
    const selected = getPrimarySelectedNode(state);
    if (!selected) return;
    const frames = listDocumentFrames(state.engine, state.documentId);
    const enclosing = findEnclosingTopLevelFrame(state.engine, selected.id);
    const defaultDest = frames.find((f) => f.id !== selected.id && f.id !== enclosing?.id)?.id
      || frames.find((f) => f.id !== selected.id)?.id
      || null;

    const beforeSnap = captureNodeSnap(state.engine, [selected.id], ['metadata']);
    const res = addInteractionToNode(state.engine, selected.id, {
      trigger: 'on_click',
      action: defaultDest ? PROTOTYPE_ACTIONS.NAVIGATE_TO : PROTOTYPE_ACTIONS.BACK,
      destinationId: defaultDest,
      transition: { type: 'dissolve', direction: 'left', durationMs: 300 },
    });
    if (res.ok) {
      recordNodeInteractionHistory(selected.id, beforeSnap, 'Add interaction');
      state.selectedInteractionId = res.interaction.id;
      state.selectedConnectionSource = 'panel-card';
      markDocChanged({ source: 'add-interaction', nodeId: selected.id, interactionId: res.interaction.id });
    } else {
      bus.emit('toast:show', { message: res.error || 'Could not add interaction' });
    }
  }

  function onRemoveFlowClick() {
    if (state.isReadOnly) return;
    const flows = getDocumentFlows(state.engine, state.documentId);
    const targetId = removeFlowBtn?.dataset?.flowId || getActiveFrameFlow(flows)?.id || (flows.length === 1 ? flows[0].id : null);
    if (!targetId) return;
    removeFlowById(targetId);
  }

  const preventBtnBlur = (event) => event.preventDefault();

  if (addFlowBtn) {
    addFlowBtn.addEventListener('mousedown', preventBtnBlur);
    addFlowBtn.addEventListener('click', onAddFlowClick);
  }

  if (removeFlowBtn) {
    removeFlowBtn.addEventListener('mousedown', preventBtnBlur);
    removeFlowBtn.addEventListener('click', onRemoveFlowClick);
  }

  if (addInteractionBtn) {
    addInteractionBtn.addEventListener('mousedown', preventBtnBlur);
    addInteractionBtn.addEventListener('click', onAddInteractionClick);
  }

  if (scrollSelectEl) {
    if (preferencesSectionEl) {
      initCustomSelects({ root: preferencesSectionEl, bus });
    }
    scrollSelectEl.addEventListener('change', onScrollPrefChange);
  }

  const unsubscribers = [
    bus.on('selection:changed', (payload) => {
      const reason = payload?.reason;
      if (reason === 'move:update' || reason === 'resize:update' || reason === 'rotate:update') {
        return;
      }
      if (!state._selectingNoodle) {
        state.selectedConnectionSource = null;
      }
      render();
    }),
    bus.on('page:changed', () => {
      state.selectedConnectionSource = null;
      render();
    }),
    bus.on('layer:structure-changed', render),
    bus.on('history:applied', render),
    bus.on('prototype:changed', (payload) => {
      if (payload?.source === 'edit-interaction-inline') {
        // Inline value edit already updated title & validation in-place without destroying focused DOM or clicks.
        return;
      }
      if (payload?.source === 'flow-value-edit' || payload?.source === 'flow-desc-edit' || payload?.source === 'frame-scroll-pref') {
        return;
      }
      render();
    }),
    bus.on('prototype:selection-changed', () => {
      syncCardSelection();
    }),
    bus.on('prototype:delete-selected', (payload) => {
      deleteSelectedInteraction(payload?.interactionId || null);
    }),
    bus.on('mode:changed', render),
  ];

  render();

  function destroy() {
    if (addFlowBtn) {
      addFlowBtn.removeEventListener('mousedown', preventBtnBlur);
      addFlowBtn.removeEventListener('click', onAddFlowClick);
    }
    if (removeFlowBtn) {
      removeFlowBtn.removeEventListener('mousedown', preventBtnBlur);
      removeFlowBtn.removeEventListener('click', onRemoveFlowClick);
    }
    if (addInteractionBtn) {
      addInteractionBtn.removeEventListener('mousedown', preventBtnBlur);
      addInteractionBtn.removeEventListener('click', onAddInteractionClick);
    }
    if (scrollSelectEl) {
      scrollSelectEl.removeEventListener('change', onScrollPrefChange);
    }
    for (const unsub of unsubscribers) {
      if (typeof unsub === 'function') unsub();
    }
  }

  return {
    render,
    syncSelection: syncCardSelection,
    selectInteraction,
    deleteInteraction: deleteInteractionById,
    deleteSelectedInteraction,
    destroy,
  };
}
