import { initCheckboxes } from './checkbox.js';
import { initColorPickers, setColorControlValue } from './colorPicker.js';
import { syncCustomSelect } from './dropdown.js';

function defaultGetActivePage(state) {
  if (!state?.engine) return null;
  const doc = state.engine.getDocument(state.documentId);
  const pageId = doc?.activePageId || state.activePageId;
  return pageId ? state.engine.getPage(pageId) : null;
}

function defaultGetSelectedNodes(state) {
  if (state?.selectionEngine && typeof state.selectionEngine.getSelectedNodes === 'function') {
    return state.selectionEngine.getSelectedNodes();
  }
  if (Array.isArray(state?.selectedNodeIds) && state?.engine) {
    return state.selectedNodeIds.map((id) => state.engine.getNode(id)).filter(Boolean);
  }
  return [];
}

const NUMERIC_INPUT_MAP = Object.freeze([
  { selector: '[data-prop-input="x"]', prop: 'x', scrubKey: 'x', axis: 'x', sensitivity: 1 },
  { selector: '[data-prop-input="y"]', prop: 'y', scrubKey: 'y', axis: 'x', sensitivity: 1 },
  { selector: '[data-prop-input="rotation"]', prop: 'rotation', scrubKey: 'rotation', axis: 'x', sensitivity: 1 },
  { selector: '[data-prop-input="w"]', prop: 'w', scrubKey: 'w', axis: 'x', sensitivity: 1 },
  { selector: '[data-prop-input="h"]', prop: 'h', scrubKey: 'h', axis: 'x', sensitivity: 1 },
  { selector: '[data-prop-input="corner-radius"]', prop: 'cornerRadius', scrubKey: 'corner-radius', axis: 'x', sensitivity: 1 },
  { selector: '[data-prop-input="opacity"]', prop: 'opacity', scrubKey: 'opacity', axis: 'x', sensitivity: 1 },
  { selector: '[data-prop-input="fill-opacity"]', prop: 'fillOpacity', scrubKey: 'fill-opacity', axis: 'x', sensitivity: 1 },
  { selector: '[data-prop-input="stroke-width"]', prop: 'strokeWidth', scrubKey: 'stroke-width', axis: 'x', sensitivity: 0.5 },
  { selector: '[data-prop-input="font-size"]', prop: 'fontSize', scrubKey: 'font-size', axis: 'x', sensitivity: 0.5 },
  { selector: '[data-prop-input="line-height"]', prop: 'lineHeight', scrubKey: 'line-height', axis: 'x', sensitivity: 0.05 },
  { selector: '[data-prop-input="letter-spacing"]', prop: 'letterSpacing', scrubKey: 'letter-spacing', axis: 'x', sensitivity: 0.25 },
  { selector: '[data-prop-input="paragraph-spacing"]', prop: 'paragraphSpacing', scrubKey: 'paragraph-spacing', axis: 'x', sensitivity: 0.5 },
]);

const SELECT_INPUT_MAP = Object.freeze([
  { selector: '[data-prop-select="font-family"]', prop: 'fontFamily', valueType: 'string' },
  { selector: '[data-prop-select="font-weight"]', prop: 'fontWeight', valueType: 'number' },
  { selector: '[data-prop-select="text-transform"]', prop: 'textTransform', valueType: 'string' },
]);

const CHOICE_GROUP_MAP = Object.freeze([
  { selector: '[data-prop-group="auto-resize"]', prop: 'autoResize' },
  { selector: '[data-prop-group="font-style"]', prop: 'fontStyle' },
  { selector: '[data-prop-group="text-align"]', prop: 'textAlign' },
  { selector: '[data-prop-group="vertical-align"]', prop: 'verticalAlign' },
  { selector: '[data-prop-group="text-decoration"]', prop: 'textDecoration' },
]);

function toggleClass(el, className, active) {
  if (!el || !el.classList || typeof el.classList.toggle !== 'function') return;
  const next = Boolean(active);
  if (typeof el.classList.contains === 'function' && el.classList.contains(className) === next) {
    return;
  }
  el.classList.toggle(className, next);
}

function setHiddenIfChanged(el, hidden) {
  if (!el) return;
  const next = Boolean(hidden);
  if (el.hidden !== next) el.hidden = next;
}

function setDisabledIfChanged(el, disabled) {
  if (!el) return;
  const next = Boolean(disabled);
  if (el.disabled !== next) el.disabled = next;
}

function setTextIfChanged(el, text) {
  if (!el) return;
  const next = String(text ?? '');
  if (el.textContent !== next) el.textContent = next;
}

function setInputValueIfChanged(el, value) {
  if (!el) return;
  const next = String(value ?? '');
  if (el.value !== next) el.value = next;
}

function setAttrIfChanged(el, name, value) {
  if (!el || typeof el.setAttribute !== 'function') return;
  const next = String(value);
  if (typeof el.getAttribute === 'function' && el.getAttribute(name) === next) return;
  el.setAttribute(name, next);
}

function setFieldMeta(wrapEl, inputEl, { disabled, incompatible, mixed, placeholder }) {
  if (wrapEl) {
    toggleClass(wrapEl, 'is-disabled', disabled && !incompatible);
    toggleClass(wrapEl, 'is-incompatible', incompatible);
    toggleClass(wrapEl, 'is-mixed', mixed);
  }
  if (inputEl) {
    const isDis = Boolean(disabled || incompatible);
    setDisabledIfChanged(inputEl, isDis);
    if (placeholder !== undefined && inputEl.placeholder !== placeholder) {
      inputEl.placeholder = placeholder;
    }
    setAttrIfChanged(inputEl, 'aria-disabled', isDis);
  }
}

const TEXT_FORMAT_PROPS = new Set([
  'fontFamily',
  'fontWeight',
  'fontStyle',
  'fontSize',
  'lineHeight',
  'letterSpacing',
  'paragraphSpacing',
  'textAlign',
  'verticalAlign',
  'textDecoration',
  'textTransform',
  'autoResize',
]);

const PROP_LABELS = Object.freeze({
  x: 'X position',
  y: 'Y position',
  rotation: 'rotation',
  w: 'width',
  h: 'height',
  cornerRadius: 'corner radius',
  opacity: 'opacity',
  fillColor: 'fill color',
  fillOpacity: 'fill opacity',
  strokeColor: 'stroke color',
  strokeWidth: 'stroke width',
  strokeVisible: 'stroke visibility',
  clipContent: 'clip content',
  fontFamily: 'font family',
  fontWeight: 'font weight',
  fontStyle: 'font style',
  fontSize: 'font size',
  lineHeight: 'line height',
  letterSpacing: 'letter spacing',
  paragraphSpacing: 'paragraph spacing',
  textAlign: 'text alignment',
  verticalAlign: 'vertical alignment',
  textDecoration: 'text decoration',
  textTransform: 'text transform',
  autoResize: 'text auto-resize',
});

export function initInspector({
  state,
  bus,
  propertyOps,
  historyOps = null,
  getActivePage = defaultGetActivePage,
  getSelectedNodes = defaultGetSelectedNodes,
} = {}) {
  if (!propertyOps) {
    throw new Error('initInspector requires injected propertyOps from @hf-fig/editor-core.');
  }

  const readonlyFields = document.querySelectorAll('[data-prop-field]');
  const fillControlEl = document.querySelector('[data-component="color-control"][data-color-key="fill"]');
  const pageBgControlEl = document.querySelector('[data-component="color-control"][data-color-key="page-bg"]');
  const strokeControlEl = document.querySelector('[data-component="color-control"][data-color-key="stroke"]');
  const clipInput = document.querySelector('[data-prop-input="clip-content"]');
  const clipWrap = document.querySelector('[data-prop-wrap="clip-content"]');
  const strokeVisInput = document.querySelector('[data-prop-input="stroke-visible"]');
  const strokeVisWrap = document.querySelector('[data-prop-wrap="stroke-visible"]');
  const aspectLockBtn = document.querySelector('[data-action="toggle-aspect-lock"]');
  const selectionTitle = document.querySelector('[data-field="selected-node-label"]');
  const selectionIcon = document.querySelector('[data-field="selected-node-icon"]');
  const headerCreateCompBtn = document.querySelector('[data-action="comp-create-header"]');
  const scrubCursorEl = document.querySelector('[data-scrub-cursor]');
  const missingFontPanelEl = document.querySelector('[data-missing-font-panel]');
  const missingFontSummaryEl = document.querySelector('[data-missing-font-summary]');
  const importMissingFontBtn = document.querySelector('[data-action="import-missing-font"]');
  const textOnlySections = typeof document.querySelectorAll === 'function'
    ? Array.from(document.querySelectorAll('[data-text-only-section], [data-text-only-row]'))
    : [];
  const sectionsById = new Map();
  if (typeof document.querySelectorAll === 'function') {
    for (const secEl of document.querySelectorAll('[data-section-id]')) {
      if (secEl?.dataset?.sectionId) {
        sectionsById.set(secEl.dataset.sectionId, secEl);
      }
    }
  }
  const positionBodyEl = sectionsById.get('position')?.querySelector?.('.panel-section-body') || null;
  const componentSectionTitleEl = sectionsById.get('component')?.querySelector?.('.panel-section-title') || null;

  if (state && typeof state.aspectRatioLocked !== 'boolean') {
    state.aspectRatioLocked = false;
  }
  let localAspectRatioLocked = Boolean(state?.aspectRatioLocked);
  let activeEdit = null; // { inputEl, prop, snapshot, startValueText, cancelled }
  let activeColorEdit = null; // { key, snapshot }
  // activeScrub tracks Pointer Lock ('pending' | 'locked') or fallback ('fallback') continuous scrubbing
  let activeScrub = null;
  let lastHandledPointerEvent = null;
  let lastSyncedSelectionKey = '';
  let lastPrimaryMissingDescriptor = null;
  const domUnsubscribers = [];

  function addDomListener(target, type, handler, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, handler, options);
    domUnsubscribers.push(() => {
      if (typeof target.removeEventListener === 'function') {
        target.removeEventListener(type, handler, options);
      }
    });
  }

  function isAspectLocked() {
    return state && typeof state.aspectRatioLocked === 'boolean'
      ? state.aspectRatioLocked
      : localAspectRatioLocked;
  }

  function setAspectLocked(next) {
    const value = Boolean(next);
    localAspectRatioLocked = value;
    if (state) {
      state.aspectRatioLocked = value;
    }
    return value;
  }

  const numericBindings = NUMERIC_INPUT_MAP.map((spec) => {
    const inputEl = document.querySelector(spec.selector);
    const wrapEl = inputEl ? document.querySelector(`[data-prop-wrap="${inputEl.dataset?.propInput || ''}"]`) : null;
    const scrubEl = spec.scrubKey ? document.querySelector(`[data-scrub-handle="${spec.scrubKey}"]`) : null;
    return { ...spec, inputEl, wrapEl, scrubEl };
  });
  const selectBindings = SELECT_INPUT_MAP.map((spec) => ({
    ...spec,
    selectEl: document.querySelector(spec.selector),
  }));
  const choiceBindings = CHOICE_GROUP_MAP.map((spec) => {
    const groupEl = document.querySelector(spec.selector);
    const buttons = groupEl && typeof groupEl.querySelectorAll === 'function'
      ? Array.from(groupEl.querySelectorAll('[data-prop-choice]'))
      : [];
    return { ...spec, groupEl, buttons };
  });
  const scrubHandleSet = new Set(numericBindings.map((b) => b.scrubEl).filter(Boolean));

  function getTextMeasurerOption() {
    if (typeof propertyOps.createCanvasTextMeasurer === 'function' && state?.canvasEngine?.getContext) {
      const ctx = state.canvasEngine.getContext();
      if (ctx) return propertyOps.createCanvasTextMeasurer(ctx);
    }
    return undefined;
  }

  function emitNodeUpdates(ids) {
    if (!ids || ids.length === 0) return;
    for (const id of ids) {
      const node = state.engine.getNode(id);
      if (node) {
        bus.emit('node:preview-updated', { id: node.id, node });
        if (node.type === 'TEXT') {
          bus.emit('node:text-changed', { id: node.id, node });
        }
      }
    }
  }

  function getLiveTargetNodes(ids) {
    if (!Array.isArray(ids)) return [];
    return ids.map((id) => state.engine.getNode(id)).filter(Boolean);
  }

  function getCurrentSelectionIds() {
    if (state?.selectionEngine?.getSelectedNodeIds) {
      return state.selectionEngine.getSelectedNodeIds();
    }
    return getSelectedNodes(state).map((n) => n.id);
  }

  function captureSnapshotForNodes(nodes) {
    if (!nodes || nodes.length === 0) return null;
    return propertyOps.capturePropertySnapshot(state.engine, nodes);
  }

  function recordPropertyCommit(prop, beforeSnapshot, candidateIds, selectionBefore = null) {
    if (!historyOps || !state?.historyManager || state.historyManager.isApplying?.() || !beforeSnapshot) {
      return null;
    }
    const ids = Array.isArray(candidateIds) ? candidateIds.filter(Boolean) : [];
    if (ids.length === 0) return null;

    const liveNodes = getLiveTargetNodes(ids);
    if (liveNodes.length === 0) return null;

    const beforePatchesAll = historyOps.convertPropertySnapshotToPatches(beforeSnapshot);
    const afterPatchesAll = historyOps.convertPropertySnapshotToPatches(captureSnapshotForNodes(liveNodes));
    const before = {};
    const after = {};
    for (const id of ids) {
      if (beforePatchesAll[id] && afterPatchesAll[id]) {
        before[id] = beforePatchesAll[id];
        after[id] = afterPatchesAll[id];
      }
    }
    if (Object.keys(before).length === 0) return null;

    const currentSel = getCurrentSelectionIds();
    const isTextFmt = TEXT_FORMAT_PROPS.has(prop);
    const label = PROP_LABELS[prop] || prop;
    return historyOps.recordNodePatchIfChanged({
      historyManager: state.historyManager,
      documentEngine: state.engine,
      type: isTextFmt
        ? historyOps.HISTORY_COMMAND_TYPES.TEXT_FORMAT
        : historyOps.HISTORY_COMMAND_TYPES.UPDATE_PROPERTY,
      description: `Change ${label}`,
      before,
      after,
      selectionBefore: selectionBefore ?? currentSel,
      selectionAfter: currentSel,
    });
  }

  function commitActiveColorEdit(key) {
    if (!activeColorEdit || activeColorEdit.key !== key) return;
    const edit = activeColorEdit;
    activeColorEdit = null;
    if (!historyOps || !state?.historyManager || state.historyManager.isApplying?.()) return;

    if (edit.key === 'page-bg') {
      if (!edit.pageId || !edit.snapshot) return;
      const afterPage = historyOps.capturePagePatchSnapshot(state.engine, edit.pageId, ['backgroundColor']);
      historyOps.recordPagePatchIfChanged({
        historyManager: state.historyManager,
        documentEngine: state.engine,
        pageId: edit.pageId,
        before: edit.snapshot,
        after: afterPage,
        description: 'Change page background',
      });
      return;
    }

    if ((edit.key === 'fill' || edit.key === 'stroke') && edit.snapshot) {
      const prop = edit.key === 'fill' ? 'fillColor' : 'strokeColor';
      recordPropertyCommit(prop, edit.snapshot, edit.targetIds, edit.selectionBefore);
    }
  }

  function syncAspectLockButton(selectedNodes, propStates = null) {
    if (!aspectLockBtn) return;
    const locked = isAspectLocked();
    const wState = propStates?.w || propertyOps.getSharedPropertyState(selectedNodes, 'w', state.engine);
    const hState = propStates?.h || propertyOps.getSharedPropertyState(selectedNodes, 'h', state.engine);
    const canEdit = !state?.isReadOnly && selectedNodes.length > 0 && wState.editable && hState.editable;
    setDisabledIfChanged(aspectLockBtn, !canEdit);
    setAttrIfChanged(aspectLockBtn, 'aria-pressed', locked);
    toggleClass(aspectLockBtn, 'is-active', locked);
  }

  function syncReadonlyFields(selectedNodes) {
    let blendMode = 'Normal';
    let strokeAlign = 'Center';

    if (selectedNodes.length === 1) {
      const single = selectedNodes[0];
      blendMode = single.metadata?.blendMode || 'Normal';
      const stroke = propertyOps.getPrimaryStroke(single);
      const rawAlign = stroke?.align ? String(stroke.align).toLowerCase() : 'center';
      strokeAlign = rawAlign.charAt(0).toUpperCase() + rawAlign.slice(1);
    } else if (selectedNodes.length > 1) {
      const firstBlend = selectedNodes[0].metadata?.blendMode || 'Normal';
      blendMode = selectedNodes.every((n) => (n.metadata?.blendMode || 'Normal') === firstBlend)
        ? firstBlend
        : propertyOps.MIXED_VALUE;
      const strokeNodes = selectedNodes.filter((n) => propertyOps.getPrimaryStroke(n));
      if (strokeNodes.length > 0) {
        const firstAlign = String(propertyOps.getPrimaryStroke(strokeNodes[0]).align || 'CENTER').toLowerCase();
        const sameAlign = strokeNodes.every(
          (n) => String(propertyOps.getPrimaryStroke(n).align || 'CENTER').toLowerCase() === firstAlign,
        );
        strokeAlign = sameAlign
          ? firstAlign.charAt(0).toUpperCase() + firstAlign.slice(1)
          : propertyOps.MIXED_VALUE;
      }
    }

    for (const field of readonlyFields) {
      if (field.tagName === 'INPUT') continue;
      const key = field.dataset?.propField;
      if (key === 'blendMode') {
        setTextIfChanged(field, blendMode);
      } else if (key === 'strokeAlign') {
        setTextIfChanged(field, strokeAlign);
      }
    }
  }

  const inspectorPropKeys = Array.from(new Set([
    'fillColor',
    'strokeColor',
    'strokeVisible',
    'clipContent',
    'w',
    'h',
    ...numericBindings.map((b) => b.prop),
    ...selectBindings.map((b) => b.prop),
    ...choiceBindings.map((b) => b.prop),
  ]));

  const RICH_TEXT_STYLE_PROPS = new Set([
    'fontFamily',
    'fontWeight',
    'fontSize',
    'fontStyle',
    'lineHeight',
    'letterSpacing',
    'textDecoration',
  ]);

  function getActivePartialTextRange(selectedNodes) {
    if (!Array.isArray(selectedNodes) || selectedNodes.length !== 1) return null;
    const node = selectedNodes[0];
    if (!node || node.type !== 'TEXT') return null;
    const range = state?.textEditor?.getSelectionRange?.();
    if (!range || range.nodeId !== node.id) return null;
    const totalLen = String(node.text?.characters || '').length;
    if (range.end <= range.start || (range.start === 0 && range.end >= totalLen)) return null;
    return { node, start: range.start, end: range.end };
  }

  const MISSING_FONT_LOCKED_PROPS = new Set([
    ...TEXT_FORMAT_PROPS,
    'fillColor',
    'fillOpacity',
  ]);

  function getDocCustomFontsForMissingCheck() {
    const doc = state?.engine?.getDocument?.(state?.documentId);
    return Array.isArray(doc?.metadata?.customFonts) ? doc.metadata.customFonts : [];
  }

  function getFontCheckerOptsForMissingCheck() {
    const checker = propertyOps?.fontStatusChecker;
    if (!checker) return {};
    const opts = {};
    if (typeof checker.isDescriptorLoaded === 'function') opts.isDescriptorLoaded = checker.isDescriptorLoaded;
    if (typeof checker.getDescriptorStatus === 'function') opts.getDescriptorStatus = checker.getDescriptorStatus;
    return opts;
  }

  function resolveSelectionMissingFontState(selectedNodes) {
    const list = Array.isArray(selectedNodes) ? selectedNodes : [];
    const checkNodeFn = typeof propertyOps?.getTextNodeMissingFonts === 'function'
      ? propertyOps.getTextNodeMissingFonts
      : null;
    const checkRangeFn = typeof propertyOps?.getTextRangeMissingFonts === 'function'
      ? propertyOps.getTextRangeMissingFonts
      : null;

    if (!checkNodeFn || list.length === 0) {
      return {
        bannerVisible: false,
        controlsLocked: false,
        lockedNodeIds: new Set(),
        missingDescriptors: [],
        primaryDescriptor: null,
      };
    }

    const customFonts = getDocCustomFontsForMissingCheck();
    const fontOpts = getFontCheckerOptsForMissingCheck();
    const descByKey = new Map();
    const nodeLockedIds = new Set();

    for (const node of list) {
      if (!node || node.type !== 'TEXT') continue;
      const res = checkNodeFn(node, customFonts, fontOpts);
      if (res.locked) {
        nodeLockedIds.add(node.id);
        for (const d of res.missingDescriptors || []) {
          const key = `${String(d.family || '').toLowerCase()}|${d.weight || 400}|${d.style || 'normal'}`;
          if (!descByKey.has(key)) descByKey.set(key, d);
        }
      }
    }

    let controlLockedNodeIds = new Set(nodeLockedIds);

    // If user is actively editing a single TEXT node and selects/places caret inside a healthy run,
    // allow styling/filling that healthy run while keeping banner info visible if other runs are missing.
    if (
      list.length === 1
      && list[0]?.type === 'TEXT'
      && state?.textEditor?.isEditing?.()
      && checkRangeFn
    ) {
      const range = state.textEditor.getSelectionRange?.();
      if (range && range.nodeId === list[0].id) {
        const rangeRes = checkRangeFn(list[0], range.start, range.end, customFonts, fontOpts);
        if (!rangeRes.locked) {
          controlLockedNodeIds = new Set();
        } else {
          controlLockedNodeIds = new Set([list[0].id]);
          for (const d of rangeRes.missingDescriptors || []) {
            const key = `${String(d.family || '').toLowerCase()}|${d.weight || 400}|${d.style || 'normal'}`;
            if (!descByKey.has(key)) descByKey.set(key, d);
          }
        }
      }
    }

    const missingDescriptors = Array.from(descByKey.values());
    return {
      bannerVisible: missingDescriptors.length > 0,
      controlsLocked: controlLockedNodeIds.size > 0,
      lockedNodeIds: controlLockedNodeIds,
      missingDescriptors,
      primaryDescriptor: missingDescriptors[0] || null,
    };
  }

  function formatMissingFontBannerText(descriptors = []) {
    return descriptors
      .slice(0, 3)
      .map((d) => {
        const stylePart = d.style === 'italic' ? ' italic' : '';
        const statusPart = d.status === 'failed' ? 'load failed' : (d.status === 'loading' ? 'loading' : 'missing');
        return `${d.family || 'Unknown'} (${d.weight || 400}${stylePart}, ${statusPart})`;
      })
      .join(' · ');
  }

  function filterNodesForPropWithMissingFonts(prop, nodes, missingState = null) {
    if (!MISSING_FONT_LOCKED_PROPS.has(prop)) return nodes;
    const ms = missingState || resolveSelectionMissingFontState(nodes);
    if (!ms.lockedNodeIds || ms.lockedNodeIds.size === 0) return nodes;
    return nodes.filter((n) => !n || !ms.lockedNodeIds.has(n.id));
  }

  function resolveInspectorPropStates(selectedNodes, missingState = null) {
    const map = typeof propertyOps.getSharedPropertyStates === 'function'
      ? propertyOps.getSharedPropertyStates(selectedNodes, inspectorPropKeys, state.engine)
      : Object.fromEntries(inspectorPropKeys.map((key) => [key, propertyOps.getSharedPropertyState(selectedNodes, key, state.engine)]));

    if (
      typeof propertyOps.getStyleStateForRange === 'function'
      && Array.isArray(selectedNodes)
      && selectedNodes.length === 1
      && selectedNodes[0]?.type === 'TEXT'
    ) {
      const node = selectedNodes[0];
      const hasRuns = Array.isArray(node.text?.runs) && node.text.runs.length > 0;
      const partial = getActivePartialTextRange(selectedNodes);
      if (hasRuns || partial) {
        const start = partial ? partial.start : 0;
        const end = partial ? partial.end : String(node.text?.characters || '').length;
        if (end > start) {
          const rangeState = propertyOps.getStyleStateForRange(node.text, start, end);
          const mixedSentinel = propertyOps.MIXED_RUN_STYLE || '__mixed__';
          for (const key of RICH_TEXT_STYLE_PROPS) {
            if (!map[key]) continue;
            const rVal = rangeState[key];
            if (rVal === mixedSentinel) {
              map[key] = { ...map[key], mixed: true, value: propertyOps.MIXED_VALUE };
            } else if (rVal !== undefined) {
              map[key] = { ...map[key], mixed: false, value: rVal };
            }
          }
          if (map.fillColor && rangeState.color !== undefined) {
            if (rangeState.color === mixedSentinel) {
              map.fillColor = { ...map.fillColor, mixed: true, value: propertyOps.MIXED_VALUE };
            } else {
              map.fillColor = { ...map.fillColor, mixed: false, value: rangeState.color };
            }
          }
        }
      }
    }

    const ms = missingState || resolveSelectionMissingFontState(selectedNodes);
    if (ms.lockedNodeIds && ms.lockedNodeIds.size > 0) {
      for (const prop of MISSING_FONT_LOCKED_PROPS) {
        const st = map[prop];
        if (!st || !st.someSupported) continue;
        const remainingEditable = (st.editableNodes || []).filter((n) => !ms.lockedNodeIds.has(n.id));
        map[prop] = {
          ...st,
          editableNodes: remainingEditable,
          editable: remainingEditable.length > 0,
          lockedByMissingFont: remainingEditable.length === 0,
        };
      }
    }
    return map;
  }

  function syncSelectedProperties({ forceInputSync = false } = {}) {
    const selectedNodes = getSelectedNodes(state);
    const activePage = getActivePage(state);
    const pageBg = activePage?.backgroundColor || '#3A3A3A';
    const count = selectedNodes.length;
    const singleNode = count === 1 ? selectedNodes[0] : null;
    const hasTextNode = selectedNodes.some((n) => n.type === 'TEXT');
    const selectionKey = selectedNodes.map((n) => n.id).join(',');
    lastSyncedSelectionKey = selectionKey;

    const missingFontState = resolveSelectionMissingFontState(selectedNodes);
    lastPrimaryMissingDescriptor = missingFontState.primaryDescriptor;
    if (missingFontPanelEl) {
      setHiddenIfChanged(missingFontPanelEl, !missingFontState.bannerVisible);
      toggleClass(missingFontPanelEl, 'is-controls-locked', missingFontState.controlsLocked);
    }
    if (missingFontSummaryEl) {
      setTextIfChanged(
        missingFontSummaryEl,
        missingFontState.bannerVisible ? formatMissingFontBannerText(missingFontState.missingDescriptors) : '',
      );
    }

    const propStates = resolveInspectorPropStates(selectedNodes, missingFontState);

    for (const textSectionEl of textOnlySections) {
      setHiddenIfChanged(textSectionEl, !hasTextNode);
    }

    if (selectionTitle) {
      if (count === 0) {
        setTextIfChanged(selectionTitle, 'Page Properties');
      } else if (singleNode) {
        setTextIfChanged(selectionTitle, `${singleNode.name} (${singleNode.type.toLowerCase()})`);
      } else {
        setTextIfChanged(selectionTitle, `${count} layers selected`);
      }
    }

    if (selectionIcon) {
      const iconUse = selectionIcon.querySelector?.('use') || null;
      if (singleNode?.type === 'COMPONENT') {
        setHiddenIfChanged(selectionIcon, false);
        if (iconUse) setAttrIfChanged(iconUse, 'href', '#ico-component');
      } else if (singleNode?.type === 'INSTANCE') {
        setHiddenIfChanged(selectionIcon, false);
        if (iconUse) setAttrIfChanged(iconUse, 'href', '#ico-instance');
      } else {
        setHiddenIfChanged(selectionIcon, true);
      }
    }

    const isReadOnly = Boolean(state?.isReadOnly);

    if (headerCreateCompBtn) {
      const hideHeaderCreate = isReadOnly
        || count === 0
        || (singleNode && (singleNode.type === 'COMPONENT' || singleNode.type === 'INSTANCE'));
      setHiddenIfChanged(headerCreateCompBtn, hideHeaderCreate);
      setDisabledIfChanged(headerCreateCompBtn, hideHeaderCreate);
    }

    const fillState = propStates.fillColor;
    const strokeColorState = propStates.strokeColor;

    // Contextual Figma-aligned section visibility (safe no-op in partial DOM tests)
    const showCompSection = Boolean(singleNode && (singleNode.type === 'COMPONENT' || singleNode.type === 'INSTANCE'));
    const isGraphicsNodeType = (n) => Boolean(n && (n.type === 'RECTANGLE' || n.type === 'ELLIPSE' || n.type === 'VECTOR'));
    const showGraphics = count === 1
      ? isGraphicsNodeType(singleNode)
      : (count >= 2 && selectedNodes.every((n) => isGraphicsNodeType(n) && !n.locked));

    if (sectionsById.size > 0) {
      const pageBgSec = sectionsById.get('page-bg');
      const posSec = sectionsById.get('position');
      setHiddenIfChanged(pageBgSec, count > 0);
      setHiddenIfChanged(posSec, count === 0);
      setHiddenIfChanged(positionBodyEl, count === 0);

      // Placeholder sections remain hidden until implemented
      for (const placeholderId of ['constraints', 'effects']) {
        setHiddenIfChanged(sectionsById.get(placeholderId), true);
      }

      setHiddenIfChanged(sectionsById.get('dimensions'), count === 0);
      setHiddenIfChanged(sectionsById.get('appearance'), count === 0);
      setHiddenIfChanged(sectionsById.get('fill'), count === 0 || !fillState.someSupported);
      setHiddenIfChanged(sectionsById.get('stroke'), count === 0 || !strokeColorState.someSupported);
      setHiddenIfChanged(sectionsById.get('graphics'), !showGraphics);
      const allFramesSelected = count > 0 && selectedNodes.every((n) => String(n?.type || '').toUpperCase() === 'FRAME');
      setHiddenIfChanged(sectionsById.get('export'), !allFramesSelected);
      setHiddenIfChanged(sectionsById.get('component'), !showCompSection);
      if (componentSectionTitleEl) {
        setTextIfChanged(componentSectionTitleEl, singleNode?.type === 'INSTANCE' ? 'Instance' : 'Component');
      }
    }

    // Numeric live fields
    for (const binding of numericBindings) {
      const { prop, inputEl, wrapEl } = binding;
      if (!inputEl) continue;

      const propState = propStates[prop];
      const isFocused = !forceInputSync
        && typeof document !== 'undefined'
        && document.activeElement === inputEl;
      const isScrubbingThis = activeScrub && activeScrub.inputEl === inputEl;

      if (prop === 'cornerRadius' && wrapEl) {
        setHiddenIfChanged(wrapEl, count > 0 && !propState.someSupported);
      }

      if (count === 0) {
        setFieldMeta(wrapEl, inputEl, {
          disabled: true,
          incompatible: false,
          mixed: false,
          placeholder: '—',
        });
        if (!isFocused && !isScrubbingThis) {
          setInputValueIfChanged(inputEl, prop === 'opacity' ? '100' : '');
        }
        continue;
      }

      if (!propState.someSupported) {
        setFieldMeta(wrapEl, inputEl, {
          disabled: false,
          incompatible: true,
          mixed: false,
          placeholder: '—',
        });
        if (!isFocused && !isScrubbingThis) {
          setInputValueIfChanged(inputEl, '');
        }
        continue;
      }

      const isLockedOut = isReadOnly || !propState.editable;
      setFieldMeta(wrapEl, inputEl, {
        disabled: isLockedOut,
        incompatible: false,
        mixed: propState.mixed,
        placeholder: propState.mixed ? propertyOps.MIXED_VALUE : '0',
      });

      if (!isFocused && !isScrubbingThis) {
        setInputValueIfChanged(
          inputEl,
          propState.mixed ? '' : propertyOps.formatPropertyNumber(propState.value),
        );
      }
    }

    // Fill color control
    if (count === 0) {
      setColorControlValue(fillControlEl, 'None', { disabled: true, preserveFocus: !forceInputSync });
    } else if (!fillState.someSupported) {
      setColorControlValue(fillControlEl, 'None', { incompatible: true, preserveFocus: !forceInputSync });
    } else {
      setColorControlValue(fillControlEl, fillState.value, {
        disabled: isReadOnly || !fillState.editable,
        mixed: fillState.mixed,
        preserveFocus: !forceInputSync,
      });
    }

    // Stroke color control + visibility checkbox
    if (count === 0) {
      setColorControlValue(strokeControlEl, 'None', { disabled: true, preserveFocus: !forceInputSync });
    } else if (!strokeColorState.someSupported) {
      setColorControlValue(strokeControlEl, 'None', { incompatible: true, preserveFocus: !forceInputSync });
    } else {
      setColorControlValue(strokeControlEl, strokeColorState.value, {
        disabled: isReadOnly || !strokeColorState.editable,
        mixed: strokeColorState.mixed,
        preserveFocus: !forceInputSync,
      });
    }

    const strokeVisState = propStates.strokeVisible;
    if (strokeVisInput) {
      const incompatible = count > 0 && !strokeVisState.someSupported;
      const disabled = isReadOnly || count === 0 || incompatible || !strokeVisState.editable;
      const nextIndet = !incompatible && strokeVisState.mixed;
      const nextChecked = !incompatible && !strokeVisState.mixed && Boolean(strokeVisState.value);
      setDisabledIfChanged(strokeVisInput, disabled);
      if (strokeVisInput.indeterminate !== nextIndet) strokeVisInput.indeterminate = nextIndet;
      if (strokeVisInput.checked !== nextChecked) strokeVisInput.checked = nextChecked;
      setAttrIfChanged(strokeVisInput, 'aria-checked', nextIndet ? 'mixed' : String(nextChecked));
      toggleClass(strokeVisWrap, 'is-disabled', isReadOnly || count === 0 || (!incompatible && !strokeVisState.editable));
      toggleClass(strokeVisWrap, 'is-incompatible', incompatible);
    }

    // Clip Content checkbox (FRAME / COMPONENT / INSTANCE only)
    const clipState = propStates.clipContent;
    setHiddenIfChanged(clipWrap, count > 0 && !clipState.someSupported);
    if (clipInput) {
      const incompatible = count > 0 && !clipState.someSupported;
      const disabled = isReadOnly || count === 0 || incompatible || !clipState.editable;
      const nextIndet = !incompatible && clipState.mixed;
      const nextChecked = !incompatible && !clipState.mixed && Boolean(clipState.value);
      setDisabledIfChanged(clipInput, disabled);
      if (clipInput.indeterminate !== nextIndet) clipInput.indeterminate = nextIndet;
      if (clipInput.checked !== nextChecked) clipInput.checked = nextChecked;
      setAttrIfChanged(clipInput, 'aria-checked', nextIndet ? 'mixed' : String(nextChecked));
      toggleClass(clipWrap, 'is-disabled', isReadOnly || count === 0 || (!incompatible && !clipState.editable));
      toggleClass(clipWrap, 'is-incompatible', incompatible);
    }

    // Page background control (editable when active page exists and not read-only)
    setColorControlValue(pageBgControlEl, pageBg, {
      disabled: isReadOnly || !activePage,
      preserveFocus: !forceInputSync,
    });

    // Text select dropdowns (fontFamily, fontWeight, textTransform)
    for (const binding of selectBindings) {
      const { prop, selectEl } = binding;
      if (!selectEl) continue;
      const propState = propStates[prop];
      if (prop === 'fontFamily' && typeof document !== 'undefined' && typeof document.createElement === 'function') {
        const docCustomFonts = state?.engine?.getDocument?.(state.documentId)?.metadata?.customFonts || [];
        const extraFamilies = new Set();
        for (const f of docCustomFonts) {
          if (f?.family) extraFamilies.add(String(f.family));
        }
        if (propState?.value && !propState.mixed && typeof propState.value === 'string') {
          extraFamilies.add(propState.value);
        }
        const existingVals = new Set(Array.from(selectEl.options || []).map((o) => o.value));
        for (const fam of extraFamilies) {
          if (!fam || fam === '__mixed__' || existingVals.has(fam)) continue;
          const opt = document.createElement('option');
          opt.value = fam;
          opt.textContent = fam;
          opt.dataset.customFont = 'true';
          selectEl.appendChild(opt);
          existingVals.add(fam);
        }
      }
      const incompatible = count > 0 && !propState.someSupported;
      const disabled = isReadOnly || count === 0 || incompatible || !propState.editable;
      const nextMixed = Boolean(propState.mixed);
      const nextVal = (count === 0 || incompatible)
        ? ''
        : (nextMixed ? '__mixed__' : String(propState.value ?? ''));

      const stateChanged = (
        selectEl.disabled !== disabled
        || Boolean(selectEl.classList?.contains?.('is-mixed')) !== nextMixed
        || Boolean(selectEl.classList?.contains?.('is-incompatible')) !== incompatible
        || selectEl.value !== nextVal
      );

      setDisabledIfChanged(selectEl, disabled);
      toggleClass(selectEl, 'is-mixed', nextMixed);
      toggleClass(selectEl, 'is-incompatible', incompatible);
      setInputValueIfChanged(selectEl, nextVal);
      if (stateChanged) {
        syncCustomSelect(selectEl);
      }
    }

    // Text choice button groups (autoResize, fontStyle, textAlign, verticalAlign, textDecoration)
    for (const binding of choiceBindings) {
      const { prop, groupEl, buttons } = binding;
      if (!groupEl) continue;
      const propState = propStates[prop];
      const incompatible = count > 0 && !propState.someSupported;
      const disabled = isReadOnly || count === 0 || incompatible || !propState.editable;
      toggleClass(groupEl, 'is-mixed', Boolean(propState.mixed));
      toggleClass(groupEl, 'is-disabled', disabled && !incompatible);
      toggleClass(groupEl, 'is-incompatible', incompatible);

      for (const btn of buttons) {
        const [, choiceVal] = String(btn.dataset?.propChoice || '').split(':');
        const isActive = !incompatible && !propState.mixed && propState.value === choiceVal;
        setDisabledIfChanged(btn, disabled);
        toggleClass(btn, 'is-active', isActive);
        setAttrIfChanged(btn, 'aria-pressed', isActive);
      }
    }

    syncAspectLockButton(selectedNodes, propStates);
    syncReadonlyFields(selectedNodes);
  }

  function getPointerLockElement() {
    if (typeof document === 'undefined') return null;
    return document.pointerLockElement || null;
  }

  function exitPointerLockSafely(targetEl = null) {
    if (typeof document === 'undefined' || typeof document.exitPointerLock !== 'function') return;
    const lockedEl = getPointerLockElement();
    if (!lockedEl) return;
    if (targetEl && lockedEl !== targetEl) return;
    try {
      const result = document.exitPointerLock();
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
    } catch {
      // Ignore exitPointerLock failures if lock was already released
    }
  }

  function acquirePointerCaptureSafely(handleEl, pointerId) {
    if (!handleEl || typeof handleEl.setPointerCapture !== 'function') return;
    try {
      handleEl.setPointerCapture(pointerId);
    } catch {
      // Ignore capture failures in synthetic test environments
    }
  }

  function releasePointerCaptureSafely(handleEl, pointerId) {
    if (!handleEl || typeof handleEl.releasePointerCapture !== 'function') return;
    try {
      if (!handleEl.hasPointerCapture || handleEl.hasPointerCapture(pointerId)) {
        handleEl.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore release errors if pointer capture was already dropped
    }
  }

  function getViewportWidth() {
    if (typeof document !== 'undefined' && Number.isFinite(document.documentElement?.clientWidth) && document.documentElement.clientWidth > 0) {
      return document.documentElement.clientWidth;
    }
    if (typeof window !== 'undefined' && Number.isFinite(window.innerWidth) && window.innerWidth > 0) {
      return window.innerWidth;
    }
    return 1280;
  }

  function getViewportHeight() {
    if (typeof document !== 'undefined' && Number.isFinite(document.documentElement?.clientHeight) && document.documentElement.clientHeight > 0) {
      return document.documentElement.clientHeight;
    }
    if (typeof window !== 'undefined' && Number.isFinite(window.innerHeight) && window.innerHeight > 0) {
      return window.innerHeight;
    }
    return 800;
  }

  function wrapViewportX(x, viewportWidth = getViewportWidth()) {
    const width = Math.max(1, Number(viewportWidth) || 1);
    const wrapped = Number(x) % width;
    const normalized = wrapped < 0 ? wrapped + width : wrapped;
    return normalized === 0 ? 0 : normalized;
  }

  function clampViewportY(y, viewportHeight = getViewportHeight()) {
    const height = Math.max(24, Number(viewportHeight) || 800);
    const half = 12;
    return Math.max(half, Math.min(height - half, Number(y) || half));
  }

  function syncVirtualCursorPosition(x, y) {
    if (!scrubCursorEl) return;
    if (scrubCursorEl.style && typeof scrubCursorEl.style.setProperty === 'function') {
      scrubCursorEl.style.setProperty('--hf-fig-scrub-x', `${x}px`);
      scrubCursorEl.style.setProperty('--hf-fig-scrub-y', `${y}px`);
    } else if (scrubCursorEl.style) {
      scrubCursorEl.style['--hf-fig-scrub-x'] = `${x}px`;
      scrubCursorEl.style['--hf-fig-scrub-y'] = `${y}px`;
    }
  }

  function activateVirtualCursor(targetHandle = null) {
    if (!activeScrub) return;
    if (targetHandle && activeScrub.handleEl !== targetHandle) return;
    activeScrub.lockState = 'locked';

    if (typeof document !== 'undefined' && document.body?.classList) {
      document.body.classList.remove('is-scrubbing-x');
      document.body.classList.add('is-scrubbing-virtual');
    }

    if (scrubCursorEl) {
      syncVirtualCursorPosition(activeScrub.virtualX, activeScrub.virtualY);
      scrubCursorEl.hidden = false;
      toggleClass(scrubCursorEl, 'is-visible', true);
    }
  }

  function deactivateVirtualCursor() {
    if (typeof document !== 'undefined' && document.body?.classList) {
      document.body.classList.remove('is-scrubbing-virtual');
      document.body.classList.remove('is-scrubbing-x');
    }
    if (scrubCursorEl) {
      toggleClass(scrubCursorEl, 'is-visible', false);
      scrubCursorEl.hidden = true;
    }
  }

  function enterFallbackMode(targetHandle = null) {
    if (!activeScrub) return;
    if (targetHandle && activeScrub.handleEl !== targetHandle) return;
    if (activeScrub.lockState === 'locked') return;
    activeScrub.lockState = 'fallback';
    if (scrubCursorEl) {
      toggleClass(scrubCursorEl, 'is-visible', false);
      scrubCursorEl.hidden = true;
    }
    if (typeof document !== 'undefined' && document.body?.classList) {
      document.body.classList.remove('is-scrubbing-virtual');
      document.body.classList.add('is-scrubbing-x');
    }
    acquirePointerCaptureSafely(activeScrub.handleEl, activeScrub.pointerId);
  }

  function applyScrubDelta(stepDeltaX, shiftKey) {
    if (!activeScrub) return;
    if (!Number.isFinite(stepDeltaX) || stepDeltaX === 0) return;

    const targetNodes = getLiveTargetNodes(activeScrub.targetIds);
    if (targetNodes.length === 0) return;

    // Accumulate horizontal delta continuously (Shift multiplies step sensitivity 5x).
    activeScrub.rawDeltaX += stepDeltaX;
    activeScrub.weightedDeltaX += stepDeltaX * (shiftKey ? 5 : 1);

    const nextValue = propertyOps.computeScrubbedValue({
      startValue: activeScrub.startValue,
      deltaPx: activeScrub.weightedDeltaX,
      sensitivity: activeScrub.sensitivity,
      shiftKey: false,
      shiftMultiplier: 5,
      prop: activeScrub.prop,
      node: targetNodes.length === 1 ? targetNodes[0] : null,
    });

    const outcome = propertyOps.applyPropertyUpdate(
      state.engine,
      targetNodes,
      activeScrub.prop,
      nextValue,
      {
        snapshot: activeScrub.snapshot,
        lockAspectRatio: (activeScrub.prop === 'w' || activeScrub.prop === 'h') && isAspectLocked(),
        measurer: getTextMeasurerOption(),
      },
    );

    if (outcome.applied) {
      activeScrub.hasChanged = true;
      activeScrub.inputEl.value = propertyOps.formatPropertyNumber(nextValue);
      emitNodeUpdates(outcome.updatedIds);
      syncSelectedProperties();
    }
  }

  function finishScrub({ rollback = false } = {}) {
    if (!activeScrub) return;
    const session = activeScrub;
    activeScrub = null;
    lastHandledPointerEvent = null;

    deactivateVirtualCursor();
    toggleClass(session.wrapEl, 'is-scrubbing', false);

    // Exit Pointer Lock AFTER clearing activeScrub so pointerlockchange does not misinterpret commit as Escape.
    exitPointerLockSafely(session.handleEl);
    releasePointerCaptureSafely(session.handleEl, session.pointerId);

    if (rollback && session.snapshot) {
      const { restoredIds } = propertyOps.restorePropertySnapshot(state.engine, session.snapshot);
      emitNodeUpdates(restoredIds);
      syncSelectedProperties({ forceInputSync: true });
      return;
    }

    if (session.hasChanged && session.snapshot) {
      recordPropertyCommit(session.prop, session.snapshot, session.targetIds, session.selectionBefore);
    }

    syncSelectedProperties({ forceInputSync: true });
  }

  const onScrubPointerMove = (event) => {
    if (!activeScrub) return;
    if (event && event === lastHandledPointerEvent) return;
    if (event?.pointerId !== undefined && event.pointerId !== activeScrub.pointerId) return;

    // During Pointer Lock, document `mousemove` (`movementX`) is the sole input source; clientX is ignored.
    if (getPointerLockElement() === activeScrub.handleEl || activeScrub.lockState === 'locked') {
      return;
    }
    lastHandledPointerEvent = event || null;

    // Fallback / pre-lock path: horizontal incremental clientX only; vertical clientY/movementY ignored.
    let stepDeltaX = 0;
    if (Number.isFinite(event?.clientX)) {
      const currentX = Number(event.clientX);
      stepDeltaX = currentX - activeScrub.lastClientX;
      activeScrub.lastClientX = currentX;
    } else if (Number.isFinite(event?.movementX)) {
      stepDeltaX = Number(event.movementX);
    }
    applyScrubDelta(stepDeltaX, Boolean(event?.shiftKey));
  };

  const onDocumentMouseMove = (event) => {
    if (!activeScrub) return;
    const lockedEl = getPointerLockElement();
    if (lockedEl !== activeScrub.handleEl && activeScrub.lockState !== 'locked') return;

    if (activeScrub.lockState !== 'locked') {
      activateVirtualCursor(activeScrub.handleEl);
    }

    // Strictly accumulate movementX during Pointer Lock; clientX is ignored.
    const moveX = Number(event?.movementX);
    const moveY = Number(event?.movementY);
    let movedVisually = false;

    if (Number.isFinite(moveX) && moveX !== 0) {
      activeScrub.virtualX = wrapViewportX(activeScrub.virtualX + moveX, getViewportWidth());
      movedVisually = true;
    }
    if (Number.isFinite(moveY) && moveY !== 0) {
      // Visual Y tracks gently within viewport bounds without ever modifying numeric property values.
      activeScrub.virtualY = clampViewportY(activeScrub.virtualY + moveY, getViewportHeight());
      movedVisually = true;
    }
    if (movedVisually) {
      syncVirtualCursorPosition(activeScrub.virtualX, activeScrub.virtualY);
    }

    if (!Number.isFinite(moveX) || moveX === 0) return;
    applyScrubDelta(moveX, Boolean(event?.shiftKey));
  };

  const onScrubEndEvent = (event) => {
    if (!activeScrub) return;
    if (event?.button !== undefined && event.button !== 0) return;
    if (event?.pointerId !== undefined && event.pointerId !== activeScrub.pointerId) return;
    finishScrub({ rollback: false });
  };

  const onScrubAbortEvent = (event) => {
    if (!activeScrub) return;
    if (event?.pointerId !== undefined && event.pointerId !== activeScrub.pointerId) return;
    finishScrub({ rollback: true });
  };

  const onLostPointerCapture = (event) => {
    if (!activeScrub) return;
    if (event?.pointerId !== undefined && event.pointerId !== activeScrub.pointerId) return;
    // Ignore lostpointercapture while Pointer Lock is pending or active.
    if (activeScrub.lockState !== 'fallback') return;
    finishScrub({ rollback: true });
  };

  function bindScrubHandle(binding) {
    const { scrubEl, inputEl, wrapEl, prop, sensitivity = 1 } = binding;
    if (!scrubEl || !inputEl) return;

    addDomListener(scrubEl, 'pointerdown', (event) => {
      if (state?.isReadOnly) return;
      if (event.button !== undefined && event.button !== 0) return;
      if (inputEl.disabled) return;

      const selectedNodes = getSelectedNodes(state);
      const filteredForLock = filterNodesForPropWithMissingFonts(prop, selectedNodes);
      const propState = propertyOps.getSharedPropertyState(filteredForLock, prop, state.engine);
      if (!propState.editable || propState.editableNodes.length === 0) return;

      event.preventDefault();
      event.stopPropagation();

      if (activeScrub) {
        finishScrub({ rollback: true });
      }

      if (typeof document !== 'undefined' && document.activeElement === inputEl) {
        inputEl.blur();
      }

      const startValue = propState.mixed
        ? Number(propertyOps.getNodeProperty(propState.editableNodes[0], prop) ?? 0)
        : Number(propState.value ?? 0);
      const snapshot = propertyOps.capturePropertySnapshot(state.engine, propState.editableNodes);
      const pointerId = event.pointerId ?? 1;
      const startClientX = Number(event.clientX ?? 0);
      const startClientY = Number(event.clientY ?? 0);
      const canUsePointerLock = typeof scrubEl.requestPointerLock === 'function'
        && (typeof document === 'undefined' || document.pointerLockEnabled !== false);

      activeScrub = {
        handleEl: scrubEl,
        inputEl,
        wrapEl,
        prop,
        sensitivity,
        pointerId,
        lockState: canUsePointerLock ? 'pending' : 'fallback',
        startClientX,
        startClientY,
        lastClientX: startClientX,
        virtualX: wrapViewportX(startClientX, getViewportWidth()),
        virtualY: clampViewportY(startClientY, getViewportHeight()),
        rawDeltaX: 0,
        weightedDeltaX: 0,
        startValue,
        snapshot,
        targetIds: propState.editableNodes.map((n) => n.id),
        selectionBefore: getCurrentSelectionIds(),
        hasChanged: false,
      };
      lastHandledPointerEvent = null;

      toggleClass(wrapEl, 'is-scrubbing', true);
      if (typeof document !== 'undefined' && document.body?.classList) {
        document.body.classList.add('is-scrubbing-x');
      }

      if (canUsePointerLock) {
        try {
          const lockAttempt = scrubEl.requestPointerLock();
          if (lockAttempt && typeof lockAttempt.then === 'function') {
            lockAttempt.then(
              () => {
                if (activeScrub && activeScrub.handleEl === scrubEl && getPointerLockElement() === scrubEl) {
                  activateVirtualCursor(scrubEl);
                  releasePointerCaptureSafely(scrubEl, pointerId);
                } else if (getPointerLockElement() === scrubEl && (!activeScrub || activeScrub.handleEl !== scrubEl)) {
                  // Pointer was released or another handle became active before async lock resolved; never leave pointer trapped locked.
                  exitPointerLockSafely(scrubEl);
                }
              },
              () => {
                enterFallbackMode(scrubEl);
              },
            );
          }
          if (getPointerLockElement() === scrubEl && activeScrub && activeScrub.handleEl === scrubEl) {
            activateVirtualCursor(scrubEl);
          }
        } catch {
          enterFallbackMode(scrubEl);
        }
      } else {
        acquirePointerCaptureSafely(scrubEl, pointerId);
      }
    });

    addDomListener(scrubEl, 'pointermove', onScrubPointerMove);
    addDomListener(scrubEl, 'pointerup', onScrubEndEvent);
    addDomListener(scrubEl, 'pointercancel', onScrubAbortEvent);
    addDomListener(scrubEl, 'lostpointercapture', onLostPointerCapture);
  }

  function bindNumericInput(binding) {
    const { prop, inputEl } = binding;
    if (!inputEl) return;

    addDomListener(inputEl, 'focus', () => {
      if (state?.isReadOnly || inputEl.disabled) return;
      const selectedNodes = getSelectedNodes(state);
      const filteredForLock = filterNodesForPropWithMissingFonts(prop, selectedNodes);
      const propState = propertyOps.getSharedPropertyState(filteredForLock, prop, state.engine);
      if (!propState.editable) return;

      activeEdit = {
        inputEl,
        prop,
        snapshot: propertyOps.capturePropertySnapshot(state.engine, propState.editableNodes),
        targetIds: propState.editableNodes.map((n) => n.id),
        selectionBefore: getCurrentSelectionIds(),
        startValueText: inputEl.value,
        cancelled: false,
      };
    });

    addDomListener(inputEl, 'input', () => {
      if (state?.isReadOnly || inputEl.disabled) return;
      const parsed = propertyOps.parseFiniteInput(inputEl.value);
      if (parsed === null) return;

      const isMatchingEdit = activeEdit && activeEdit.inputEl === inputEl;
      const rawTargetNodes = isMatchingEdit
        ? getLiveTargetNodes(activeEdit.targetIds)
        : getSelectedNodes(state);
      const targetNodes = filterNodesForPropWithMissingFonts(prop, rawTargetNodes);

      if (targetNodes.length === 0) return;

      const partial = RICH_TEXT_STYLE_PROPS.has(prop) ? getActivePartialTextRange(targetNodes) : null;
      if (partial && typeof propertyOps.updateTextRangeStyle === 'function') {
        const updated = propertyOps.updateTextRangeStyle(
          state.engine,
          partial.node.id,
          partial.start,
          partial.end,
          { [prop]: parsed },
          { measurer: getTextMeasurerOption() },
        );
        if (updated) {
          emitNodeUpdates([updated.id]);
          syncSelectedProperties();
        }
        return;
      }

      const outcome = propertyOps.applyPropertyUpdate(
        state.engine,
        targetNodes,
        prop,
        parsed,
        {
          snapshot: isMatchingEdit ? activeEdit.snapshot : null,
          lockAspectRatio: (prop === 'w' || prop === 'h') && isAspectLocked(),
          measurer: getTextMeasurerOption(),
        },
      );

      if (outcome.applied) {
        emitNodeUpdates(outcome.updatedIds);
        syncSelectedProperties();
      }
    });

    addDomListener(inputEl, 'keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (activeEdit && activeEdit.inputEl === inputEl) {
          activeEdit.cancelled = true;
          const { restoredIds } = propertyOps.restorePropertySnapshot(state.engine, activeEdit.snapshot);
          emitNodeUpdates(restoredIds);
          inputEl.value = activeEdit.startValueText;
          activeEdit = null;
        }
        syncSelectedProperties({ forceInputSync: true });
        inputEl.blur();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const isMatchingEdit = activeEdit && activeEdit.inputEl === inputEl;
        const editSession = isMatchingEdit ? activeEdit : null;
        const parsed = propertyOps.parseFiniteInput(inputEl.value);
        if (parsed !== null) {
          const rawTargets = editSession
            ? getLiveTargetNodes(editSession.targetIds)
            : getSelectedNodes(state);
          const targetNodes = filterNodesForPropWithMissingFonts(prop, rawTargets);
          const beforeSnap = editSession ? editSession.snapshot : captureSnapshotForNodes(targetNodes);
          const selBefore = editSession ? editSession.selectionBefore : getCurrentSelectionIds();
          const outcome = propertyOps.applyPropertyUpdate(
            state.engine,
            targetNodes,
            prop,
            parsed,
            {
              snapshot: editSession ? editSession.snapshot : null,
              lockAspectRatio: (prop === 'w' || prop === 'h') && isAspectLocked(),
              measurer: getTextMeasurerOption(),
            },
          );
          if (outcome.applied) {
            emitNodeUpdates(outcome.updatedIds);
          }
          if (beforeSnap) {
            const commitIds = editSession ? editSession.targetIds : outcome.updatedIds;
            recordPropertyCommit(prop, beforeSnap, commitIds, selBefore);
          }
        } else if (editSession && !editSession.cancelled) {
          recordPropertyCommit(prop, editSession.snapshot, editSession.targetIds, editSession.selectionBefore);
        }
        activeEdit = null;
        syncSelectedProperties({ forceInputSync: true });
        inputEl.blur();
      }
    });

    addDomListener(inputEl, 'blur', () => {
      if (activeEdit && activeEdit.inputEl === inputEl) {
        const editSession = activeEdit;
        activeEdit = null;
        if (!editSession.cancelled) {
          recordPropertyCommit(prop, editSession.snapshot, editSession.targetIds, editSession.selectionBefore);
        }
      }
      syncSelectedProperties({ forceInputSync: true });
    });
  }

  for (const binding of numericBindings) {
    bindNumericInput(binding);
    if (binding.scrubEl) {
      bindScrubHandle(binding);
    }
  }

  for (const binding of selectBindings) {
    const { prop, selectEl, valueType } = binding;
    if (!selectEl) continue;
    addDomListener(selectEl, 'change', () => {
      if (state?.isReadOnly || selectEl.disabled || selectEl.value === '__mixed__' || !selectEl.value) return;
      const rawNodes = getSelectedNodes(state);
      const nodes = filterNodesForPropWithMissingFonts(prop, rawNodes);
      if (nodes.length === 0) return;
      const rawVal = valueType === 'number' ? Number(selectEl.value) : selectEl.value;
      const beforeSnap = captureSnapshotForNodes(nodes);
      const selBefore = getCurrentSelectionIds();
      const partial = RICH_TEXT_STYLE_PROPS.has(prop) ? getActivePartialTextRange(nodes) : null;
      if (partial && typeof propertyOps.updateTextRangeStyle === 'function') {
        const updated = propertyOps.updateTextRangeStyle(
          state.engine,
          partial.node.id,
          partial.start,
          partial.end,
          { [prop]: rawVal },
          { measurer: getTextMeasurerOption() },
        );
        if (updated) {
          emitNodeUpdates([updated.id]);
          recordPropertyCommit(prop, beforeSnap, [updated.id], selBefore);
        }
        syncSelectedProperties({ forceInputSync: true });
        return;
      }
      const outcome = propertyOps.applyPropertyUpdate(state.engine, nodes, prop, rawVal, {
        measurer: getTextMeasurerOption(),
      });
      if (outcome.applied) {
        emitNodeUpdates(outcome.updatedIds);
        recordPropertyCommit(prop, beforeSnap, outcome.updatedIds, selBefore);
      }
      syncSelectedProperties({ forceInputSync: true });
    });
  }

  for (const binding of choiceBindings) {
    for (const btn of binding.buttons) {
      addDomListener(btn, 'click', () => {
        if (state?.isReadOnly || btn.disabled) return;
        const [propName, val] = String(btn.dataset?.propChoice || '').split(':');
        if (!propName || val === undefined) return;
        const rawNodes = getSelectedNodes(state);
        const nodes = filterNodesForPropWithMissingFonts(propName, rawNodes);
        if (nodes.length === 0) return;
        const beforeSnap = captureSnapshotForNodes(nodes);
        const selBefore = getCurrentSelectionIds();
        const partial = RICH_TEXT_STYLE_PROPS.has(propName) ? getActivePartialTextRange(nodes) : null;
        if (partial && typeof propertyOps.updateTextRangeStyle === 'function') {
          const updated = propertyOps.updateTextRangeStyle(
            state.engine,
            partial.node.id,
            partial.start,
            partial.end,
            { [propName]: val },
            { measurer: getTextMeasurerOption() },
          );
          if (updated) {
            emitNodeUpdates([updated.id]);
            recordPropertyCommit(propName, beforeSnap, [updated.id], selBefore);
          }
          syncSelectedProperties({ forceInputSync: true });
          return;
        }
        const outcome = propertyOps.applyPropertyUpdate(state.engine, nodes, propName, val, {
          measurer: getTextMeasurerOption(),
        });
        if (outcome.applied) {
          emitNodeUpdates(outcome.updatedIds);
          recordPropertyCommit(propName, beforeSnap, outcome.updatedIds, selBefore);
        }
        syncSelectedProperties({ forceInputSync: true });
      });
    }
  }

  if (importMissingFontBtn) {
    addDomListener(importMissingFontBtn, 'click', () => {
      bus?.emit?.('action:open-font-manager', lastPrimaryMissingDescriptor || {});
    });
  }

  if (aspectLockBtn) {
    addDomListener(aspectLockBtn, 'click', () => {
      if (state?.isReadOnly || aspectLockBtn.disabled) return;
      const locked = setAspectLocked(!isAspectLocked());
      syncAspectLockButton(getSelectedNodes(state));
      bus.emit('aspect-lock:changed', { locked });
    });
  }

  initColorPickers({
    onColorEditStart({ key }) {
      if (state?.isReadOnly) return;
      if (key === 'page-bg') {
        const activePage = getActivePage(state);
        if (!activePage) return;
        activeColorEdit = {
          key,
          pageId: activePage.id,
          snapshot: historyOps?.capturePagePatchSnapshot?.(state.engine, activePage.id, ['backgroundColor'])
            || { backgroundColor: activePage.backgroundColor },
        };
        return;
      }
      if (key !== 'fill' && key !== 'stroke') return;
      const prop = key === 'fill' ? 'fillColor' : 'strokeColor';
      const nodes = filterNodesForPropWithMissingFonts(prop, getSelectedNodes(state));
      const propState = propertyOps.getSharedPropertyState(nodes, prop, state.engine);
      if (!propState.editable) return;
      activeColorEdit = {
        key,
        snapshot: propertyOps.capturePropertySnapshot(state.engine, propState.editableNodes),
        targetIds: propState.editableNodes.map((n) => n.id),
        selectionBefore: getCurrentSelectionIds(),
      };
    },
    onColorChange({ key, color, committed }) {
      if (state?.isReadOnly) return;
      if (key === 'page-bg') {
        const activePage = getActivePage(state);
        if (!activePage) return;
        if (!activeColorEdit || activeColorEdit.key !== key) {
          activeColorEdit = {
            key,
            pageId: activePage.id,
            snapshot: historyOps?.capturePagePatchSnapshot?.(state.engine, activePage.id, ['backgroundColor'])
              || { backgroundColor: activePage.backgroundColor },
          };
        }
        state.engine.updatePage(activePage.id, { backgroundColor: color });
        bus.emit('canvas:background-changed', { color });
        if (committed) {
          commitActiveColorEdit(key);
        }
        syncSelectedProperties();
      } else if (key === 'fill' || key === 'stroke') {
        const prop = key === 'fill' ? 'fillColor' : 'strokeColor';
        const nodes = filterNodesForPropWithMissingFonts(prop, getSelectedNodes(state));
        if (nodes.length === 0) return;
        if (!activeColorEdit || activeColorEdit.key !== key) {
          const propState = propertyOps.getSharedPropertyState(nodes, prop, state.engine);
          if (propState.editable) {
            activeColorEdit = {
              key,
              snapshot: propertyOps.capturePropertySnapshot(state.engine, propState.editableNodes),
              targetIds: propState.editableNodes.map((n) => n.id),
              selectionBefore: getCurrentSelectionIds(),
            };
          }
        }
        const partial = key === 'fill' ? getActivePartialTextRange(nodes) : null;
        if (partial && typeof propertyOps.updateTextRangeStyle === 'function') {
          const updated = propertyOps.updateTextRangeStyle(
            state.engine,
            partial.node.id,
            partial.start,
            partial.end,
            { color },
            { measurer: getTextMeasurerOption() },
          );
          if (updated) {
            emitNodeUpdates([updated.id]);
          }
        } else {
          const outcome = propertyOps.applyPropertyUpdate(state.engine, nodes, prop, color);
          if (outcome.applied) {
            emitNodeUpdates(outcome.updatedIds);
          }
        }
        if (committed) {
          commitActiveColorEdit(key);
        }
        syncSelectedProperties();
      }
    },
    onColorEditEnd({ key }) {
      commitActiveColorEdit(key);
    },
    onColorPreviewCancel({ key }) {
      if (activeColorEdit && activeColorEdit.key === key && activeColorEdit.snapshot) {
        if (key === 'page-bg' && activeColorEdit.pageId) {
          state.engine.updatePage(activeColorEdit.pageId, activeColorEdit.snapshot);
          bus.emit('canvas:background-changed', { color: activeColorEdit.snapshot.backgroundColor });
        } else {
          const { restoredIds } = propertyOps.restorePropertySnapshot(state.engine, activeColorEdit.snapshot);
          emitNodeUpdates(restoredIds);
        }
      }
      activeColorEdit = null;
      syncSelectedProperties({ forceInputSync: true });
    },
  });

  initCheckboxes({
    onChange({ propInput, checked }) {
      if (state?.isReadOnly) return;
      const nodes = getSelectedNodes(state);
      if (nodes.length === 0) return;
      let prop = null;
      if (propInput === 'clip-content') prop = 'clipContent';
      else if (propInput === 'stroke-visible') prop = 'strokeVisible';
      if (!prop) return;

      const beforeSnap = captureSnapshotForNodes(nodes);
      const selBefore = getCurrentSelectionIds();
      const outcome = propertyOps.applyPropertyUpdate(state.engine, nodes, prop, checked);
      if (outcome.applied) {
        emitNodeUpdates(outcome.updatedIds);
        recordPropertyCommit(prop, beforeSnap, outcome.updatedIds, selBefore);
      }
      syncSelectedProperties({ forceInputSync: true });
    },
  });

  const onWindowKeyDown = (event) => {
    if (event.key === 'Escape' && activeScrub) {
      event.preventDefault();
      event.stopPropagation();
      finishScrub({ rollback: true });
    }
  };

  const onWindowBlur = () => {
    if (activeScrub) {
      finishScrub({ rollback: true });
    }
  };

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.hidden && activeScrub) {
      finishScrub({ rollback: true });
    }
  };

  const onPointerLockChange = () => {
    const lockedEl = getPointerLockElement();
    if (!activeScrub) {
      // Never leave any scrub handle holding Pointer Lock after a fast click or closed session.
      if (lockedEl && scrubHandleSet.has(lockedEl)) {
        exitPointerLockSafely(lockedEl);
      }
      return;
    }

    if (lockedEl === activeScrub.handleEl) {
      activateVirtualCursor(activeScrub.handleEl);
      releasePointerCaptureSafely(activeScrub.handleEl, activeScrub.pointerId);
      return;
    }

    // If Pointer Lock was exited externally while locked (e.g. browser intercepted Escape to unlock),
    // treat it as scrub cancellation and roll back to snapshot immediately.
    if (activeScrub.lockState === 'locked') {
      finishScrub({ rollback: true });
    }
  };

  const onPointerLockError = () => {
    if (!activeScrub) return;
    if (activeScrub.lockState === 'pending') {
      enterFallbackMode(activeScrub.handleEl);
    }
  };

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('keydown', onWindowKeyDown, { capture: true });
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('pointermove', onScrubPointerMove);
    window.addEventListener('pointerup', onScrubEndEvent);
    window.addEventListener('pointercancel', onScrubAbortEvent);
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('mousemove', onDocumentMouseMove);
    document.addEventListener('mouseup', onScrubEndEvent);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    document.addEventListener('pointerlockerror', onPointerLockError);
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  const busUnsubscribers = [
    bus.on('tabs:changed', ({ group, tabId }) => {
      if (group === 'inspector') {
        state.activeInspectorTab = tabId;
      }
    }),
    bus.on('selection:select', () => {
      const nextKey = getSelectedNodes(state).map((n) => n.id).join(',');
      if (nextKey !== lastSyncedSelectionKey) {
        activeEdit = null;
        activeColorEdit = null;
      }
      syncSelectedProperties({ forceInputSync: true });
    }),
    bus.on('selection:changed', () => {
      const nextKey = getSelectedNodes(state).map((n) => n.id).join(',');
      if (nextKey !== lastSyncedSelectionKey) {
        activeEdit = null;
        activeColorEdit = null;
      }
      syncSelectedProperties();
    }),
    bus.on('node:text-changed', () => syncSelectedProperties()),
    bus.on('text-editor:selection-changed', () => syncSelectedProperties({ forceInputSync: true })),
    bus.on('fonts:updated', () => syncSelectedProperties({ forceInputSync: true })),
    bus.on('fonts:loaded', () => syncSelectedProperties({ forceInputSync: true })),
    bus.on('layer:renamed', () => syncSelectedProperties()),
    bus.on('layer:structure-changed', () => syncSelectedProperties()),
    bus.on('layer:toggle-lock', () => syncSelectedProperties({ forceInputSync: true })),
    bus.on('history:applied', () => syncSelectedProperties({ forceInputSync: true })),
    bus.on('page:changed', () => {
      if (activeScrub) {
        finishScrub({ rollback: true });
      }
      syncSelectedProperties({ forceInputSync: true });
    }),
    bus.on('workspace:layout-changed', () => {
      if (activeScrub) {
        finishScrub({ rollback: true });
      }
    }),
    bus.on('workspace:toggle-collapse', () => {
      if (activeScrub) {
        finishScrub({ rollback: true });
      }
    }),
    bus.on('overlay:close-all', () => {
      if (activeScrub) {
        finishScrub({ rollback: true });
      }
    }),
  ];

  syncSelectedProperties({ forceInputSync: true });

  return {
    sync: syncSelectedProperties,
    isScrubbing: () => Boolean(activeScrub),
    getScrubMode: () => activeScrub?.lockState || null,
    getVirtualCursorState: () => ({
      visible: Boolean(scrubCursorEl && !scrubCursorEl.hidden && scrubCursorEl.classList?.contains('is-visible')),
      x: activeScrub ? activeScrub.virtualX : null,
      y: activeScrub ? activeScrub.virtualY : null,
    }),
    isAspectRatioLocked: () => isAspectLocked(),
    cancelActiveScrub: () => finishScrub({ rollback: true }),
    destroy() {
      if (activeScrub) {
        finishScrub({ rollback: true });
      }
      deactivateVirtualCursor();
      const lockedEl = getPointerLockElement();
      if (lockedEl && scrubHandleSet.has(lockedEl)) {
        exitPointerLockSafely(lockedEl);
      }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('keydown', onWindowKeyDown, { capture: true });
        window.removeEventListener('blur', onWindowBlur);
        window.removeEventListener('pointermove', onScrubPointerMove);
        window.removeEventListener('pointerup', onScrubEndEvent);
        window.removeEventListener('pointercancel', onScrubAbortEvent);
      }
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('mousemove', onDocumentMouseMove);
        document.removeEventListener('mouseup', onScrubEndEvent);
        document.removeEventListener('pointerlockchange', onPointerLockChange);
        document.removeEventListener('pointerlockerror', onPointerLockError);
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      for (const unsub of domUnsubscribers) {
        if (typeof unsub === 'function') unsub();
      }
      domUnsubscribers.length = 0;
      for (const unsub of busUnsubscribers) {
        if (typeof unsub === 'function') unsub();
      }
    },
  };
}
