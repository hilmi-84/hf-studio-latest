import {
  NODE_TYPES,
  createDocumentEngine,
  createInitialDocument,
} from '/packages/document-engine/src/index.js';
import { createHistoryManager, createSelectionEngine } from '/packages/editor-core/src/index.js';

const NODE_ICON_MAP = {
  [NODE_TYPES.FRAME]: 'ico-frame',
  [NODE_TYPES.SECTION]: 'ico-section',
  [NODE_TYPES.GROUP]: 'ico-group',
  [NODE_TYPES.COMPONENT]: 'ico-component',
  [NODE_TYPES.INSTANCE]: 'ico-instance',
  [NODE_TYPES.RECTANGLE]: 'ico-rect',
  [NODE_TYPES.ELLIPSE]: 'ico-ellipse',
  [NODE_TYPES.LINE]: 'ico-line',
  [NODE_TYPES.TEXT]: 'ico-text',
  [NODE_TYPES.VECTOR]: 'ico-vector',
};

export function getNodeIconId(type) {
  return NODE_ICON_MAP[type] || 'ico-rect';
}

function loadDocumentIntoEngine(engine) {
  const payloadEl = typeof document !== 'undefined'
    ? document.getElementById('hf-frame-initial-document')
    : null;

  if (payloadEl && payloadEl.textContent) {
    try {
      const parsed = JSON.parse(payloadEl.textContent);
      const result = engine.deserializeDocument(parsed);
      return result.document;
    } catch {
      // Fallback safely to engine's authoritative initial document generator
    }
  }

  return createInitialDocument(engine);
}

function readInitialIsReadOnly() {
  const metaEl = typeof document !== 'undefined'
    ? document.getElementById('hf-frame-project-meta')
    : null;
  if (!metaEl || !metaEl.textContent) return false;
  try {
    const parsed = JSON.parse(metaEl.textContent);
    return Boolean(parsed?.isReadOnly === true || parsed?.canEdit === false);
  } catch {
    return false;
  }
}

export function getActiveDocument(state) {
  return state.engine.getDocument(state.documentId);
}

export function getPages(state) {
  const doc = getActiveDocument(state);
  if (!doc) return [];
  return doc.pageIds.map((pid) => state.engine.getPage(pid)).filter(Boolean);
}

export function getActivePage(state) {
  const doc = getActiveDocument(state);
  if (!doc || !doc.activePageId) return null;
  return state.engine.getPage(doc.activePageId);
}

export function getSelectedNodeIds(state) {
  return state.selectionEngine ? state.selectionEngine.getSelectedNodeIds() : [];
}

export function getSelectedNodes(state) {
  return state.selectionEngine ? state.selectionEngine.getSelectedNodes() : [];
}

export function getPrimarySelectedNode(state) {
  return state.selectionEngine ? state.selectionEngine.getPrimarySelectedNode() : null;
}

export function getSelectedNode(state) {
  return getPrimarySelectedNode(state);
}

export function createInitialState() {
  const engine = createDocumentEngine();
  const doc = loadDocumentIntoEngine(engine);
  const selectionEngine = createSelectionEngine({
    documentEngine: engine,
    documentId: doc.id,
    canvasEngine: null,
  });

  const historyManager = createHistoryManager({
    maxEntries: 100,
    getSelection: () => selectionEngine.getSelectedNodeIds(),
    restoreSelection: (nodeIds) => {
      if (!Array.isArray(nodeIds)) return;
      const validIds = nodeIds.filter((id) => Boolean(engine.getNode(id)));
      if (validIds.length > 0) {
        selectionEngine.selectMultiple(validIds);
      } else {
        selectionEngine.clear();
      }
    },
  });
  selectionEngine.setHistoryManager(historyManager);

  const defaultSelected = engine.getNode('node-rect-primary-btn')
    ? 'node-rect-primary-btn'
    : (doc.activePageId ? engine.flattenNodeTree(doc.activePageId)[0]?.node.id ?? null : null);

  if (defaultSelected) {
    selectionEngine.select(defaultSelected);
  }

  const state = {
    engine,
    selectionEngine,
    historyManager,
    canvasEngine: null,
    documentId: doc.id,
    activeTool: 'move',
    previousToolBeforeSpace: null,
    isSpacePanning: false,
    activeSidebarTab: 'file',
    activeInspectorTab: 'design',
    activeBottomMode: 'design',
    workspaceCollapsed: false,
    aspectRatioLocked: false,
    leftPanelWidth: 240,
    rightPanelWidth: 244,
    expandedIds: new Set([
      'node-frame-hero',
      'node-group-nav',
      'node-group-hero',
      'node-frame-card',
      'node-frame-plays',
      'node-frame-tiktok',
    ]),
    zoom: 0.52,
    panX: 0,
    panY: 0,
    gridVisible: true,
    rulersVisible: true,
    openMenu: null,
    editingVectorNodeId: null,
    selectedAnchor: null,
    penDraftSession: null,
    projectAssets: [],
    activeProjectKey: null,
    imageCache: null,
    vectorOverlay: null,
    activeEditorMode: 'design',
    isReadOnly: readInitialIsReadOnly(),
    selectedInteractionId: null,
    selectedConnectionSource: null,
    selectedFlowId: null,
    prototypeOverlay: null,
    prototypePreviewOpen: false,
    shareDialogOpen: false,
    clipboard: null,
    internalClipboardPriority: false,
    lastCanvasCursorDocPoint: null,
    getViewportCenterDocPoint: null,
    imageImporter: null,
  };

  // Single source of truth: keep `selectedLayerId` strictly delegated to `selectionEngine`.
  Object.defineProperty(state, 'selectedLayerId', {
    enumerable: true,
    configurable: true,
    get() {
      return selectionEngine.getPrimarySelectedNodeId();
    },
    set(nextId) {
      if (!nextId) {
        selectionEngine.clear();
      } else {
        selectionEngine.select(nextId);
      }
    },
  });

  return state;
}
