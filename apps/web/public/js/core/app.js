import { createEventBus } from './eventBus.js';
import { createInitialState, getActivePage, getSelectedNodes } from './state.js';
import { initKeyboardShortcuts } from './keyboard.js';
import { initButtons } from '../components/button.js';
import { initTooltips } from '../components/tooltip.js';
import { initTabs } from '../components/tabs.js';
import { initPanelSections } from '../components/panelSection.js';
import { initModal } from '../components/modal.js';
import { initToolbar } from '../components/toolbar.js';
import { initSidebar } from '../components/sidebar.js';
import { initInspector } from '../components/inspector.js';
import { initGraphicsInspector } from '../components/graphicsInspector.js';
import { initComponentInspector } from '../components/componentInspector.js';
import { initContextMenu } from '../components/contextMenu.js';
import { initCustomDropdowns, initCustomSelects } from '../components/dropdown.js';
import { initViewport } from '../editor/viewport.js?rev=18.6';
import { initPrototypeOverlay } from '../editor/prototypeOverlay.js';
import { initPrototypePreview } from '../editor/prototypePreview.js';
import { initPrototypePanel } from '../components/prototypePanel.js';
import { initExportPanel } from '../components/exportPanel.js';
import { initShareDialog } from '../components/shareDialog.js';
import { initWorkspacePanels } from './workspaceLayout.js';
import { initAutosave } from './autosave.js';
import { initThumbnailSync } from './thumbnailGenerator.js';
import { initClipboard } from './clipboard.js';
import { initImageImporter } from '../editor/imageImporter.js';
import { initModeController } from './modeController.js';
import { initDeveloperOverlay } from '../editor/developerOverlay.js';
import { initDeveloperPanel } from '../components/developerPanel.js';
import { initWebToFrame } from '../editor/webToFrame.js';
import { initFontManager } from '../components/fontManager.js';
import { initDemoSwitcher } from '../components/demoSwitcher.js';
import { createWorkspaceBackend } from './workspaceBackend.js';
import {
  getFontDescriptorLoadStatus,
  isFontDescriptorLoaded,
} from './fontLoader.js';
import {
  ACCEPTED_CLIPBOARD_IMAGE_MIMES,
  HISTORY_COMMAND_TYPES,
  MAX_IMPORT_IMAGE_BYTES,
  MIXED_VALUE,
  SUPPORTED_IMPORT_IMAGE_MIMES,
  applyPropertyUpdate,
  buildComponentSummaryList,
  canPerformBooleanOperation,
  captureDocumentPatchSnapshot,
  captureNodePatchSnapshots,
  capturePagePatchSnapshot,
  capturePropertySnapshot,
  captureSubtreeSnapshot,
  commitVectorPathEdit,
  computeClipboardBounds,
  computeImportedImagePlacements,
  computeScrubbedValue,
  convertPropertySnapshotToPatches,
  convertShapeToVector,
  copySelectionToClipboard,
  countInstanceOverrides,
  createComponentFromSelection,
  createInstanceFromComponent,
  createPageWithHistory,
  deleteComponentSafely,
  deleteLayersSafely,
  deletePageSafely,
  deriveImageLayerName,
  detachInstance,
  detectClientImageMimeFromBytes,
  duplicatePageWithHistory,
  duplicateSelection,
  executeBooleanOperation,
  extractRasterDimensionsFromBytes,
  filterRootNodeIds,
  formatPropertyNumber,
  getNodeProperty,
  getNodeSiblingIndex,
  getPrimaryStroke,
  getSharedPropertyState,
  getSharedPropertyStates,
  inspectLayerDeletionImpact,
  inspectPageDeletionImpact,
  normalizeDeclaredImageMime,
  parseFiniteInput,
  pasteFromClipboard,
  placeImportedImageLayers,
  recordCreateNode,
  recordDeletedSubtrees,
  recordDocumentPatchIfChanged,
  recordDuplicateNode,
  recordHierarchyChange,
  recordNodePatchIfChanged,
  recordPagePatchIfChanged,
  recordPasteNodes,
  renamePageWithHistory,
  reorderPagesWithHistory,
  resetInstanceOverride,
  restorePropertySnapshot,
  setInstanceOverride,
  setPrimaryFillType,
  setVectorAnchorType,
  toggleContourClosed,
  toggleNodeAsMask,
  uint8ArrayToBase64,
  updateComponentMeta,
  updatePrimaryFill,
  validateAndPrepareClientImageBytes,
  validatePageName,
} from '/packages/editor-core/src/index.js';
import { flattenResolvedInstanceChildren } from '/packages/document-engine/src/index.js';
import {
  addGradientStop,
  collectMaskedSiblingIds,
  getLinearGradientAngleDeg,
  getLinearGradientEndpointsForAngle,
  isMaskEligibleNode,
  isMaskNode,
  removeGradientStop,
  updateGradientStop,
} from '/packages/graphics-engine/src/index.js';
import {
  MIXED_RUN_STYLE,
  createCanvasTextMeasurer,
  getStyleStateForRange,
  getTextNodeMissingFonts,
  getTextRangeMissingFonts,
  updateTextRangeStyle,
} from '/packages/text-engine/src/index.js';

const propertyOps = {
  MIXED_VALUE,
  MIXED_RUN_STYLE,
  applyPropertyUpdate,
  capturePropertySnapshot,
  computeScrubbedValue,
  createCanvasTextMeasurer,
  fontStatusChecker: {
    isDescriptorLoaded: isFontDescriptorLoaded,
    getDescriptorStatus: getFontDescriptorLoadStatus,
  },
  formatPropertyNumber,
  getNodeProperty,
  getPrimaryStroke,
  getSharedPropertyState,
  getSharedPropertyStates,
  getStyleStateForRange,
  getTextNodeMissingFonts,
  getTextRangeMissingFonts,
  parseFiniteInput,
  restorePropertySnapshot,
  updateTextRangeStyle,
};

const historyOps = {
  HISTORY_COMMAND_TYPES,
  captureDocumentPatchSnapshot,
  captureNodePatchSnapshots,
  capturePagePatchSnapshot,
  captureSubtreeSnapshot,
  convertPropertySnapshotToPatches,
  filterRootNodeIds,
  getNodeSiblingIndex,
  recordCreateNode,
  recordDeletedSubtrees,
  recordDocumentPatchIfChanged,
  recordDuplicateNode,
  recordHierarchyChange,
  recordNodePatchIfChanged,
  recordPagePatchIfChanged,
  recordPasteNodes,
};

const clipboardOps = {
  computeClipboardBounds,
  copySelectionToClipboard,
  duplicateSelection,
  pasteFromClipboard,
};

const imageImportOps = {
  ACCEPTED_CLIPBOARD_IMAGE_MIMES,
  MAX_IMPORT_IMAGE_BYTES,
  SUPPORTED_IMPORT_IMAGE_MIMES,
  computeImportedImagePlacements,
  deriveImageLayerName,
  detectClientImageMimeFromBytes,
  extractRasterDimensionsFromBytes,
  normalizeDeclaredImageMime,
  placeImportedImageLayers,
  uint8ArrayToBase64,
  validateAndPrepareClientImageBytes,
};

const graphicsOps = {
  addGradientStop,
  canPerformBooleanOperation,
  commitVectorPathEdit,
  convertShapeToVector,
  executeBooleanOperation,
  getLinearGradientAngleDeg,
  getLinearGradientEndpointsForAngle,
  isMaskEligibleNode,
  isMaskNode,
  removeGradientStop,
  setPrimaryFillType,
  setVectorAnchorType,
  toggleContourClosed,
  toggleNodeAsMask,
  updateGradientStop,
  updatePrimaryFill,
};

const maskOps = {
  collectMaskedSiblingIds,
  isMaskNode,
};

const componentOps = {
  buildComponentSummaryList,
  countInstanceOverrides,
  createComponentFromSelection,
  createInstanceFromComponent,
  deleteComponentSafely,
  deleteLayersSafely,
  detachInstance,
  flattenResolvedInstanceChildren,
  inspectLayerDeletionImpact,
  resetInstanceOverride,
  setInstanceOverride,
  updateComponentMeta,
};

const pageOps = {
  createPageWithHistory,
  deletePageSafely,
  duplicatePageWithHistory,
  inspectPageDeletionImpact,
  renamePageWithHistory,
  reorderPagesWithHistory,
  validatePageName,
};

async function bootstrap() {
  const bus = createEventBus();
  const state = createInitialState();
  state.workspaceBackend = createWorkspaceBackend({ state, bus });

  if (state.workspaceBackend.isDemoMode()) {
    await state.workspaceBackend.hydrateDemoWorkspace();
  }

  state.historyManager.onChange((payload) => {
    bus.emit('history:changed', payload);
    if (payload.reason === 'undo' || payload.reason === 'redo') {
      bus.emit('history:applied', payload);
      if (payload.structureChanged) {
        bus.emit('layer:structure-changed', {
          action: payload.reason,
          affectedNodeIds: payload.affectedNodeIds,
        });
      } else if (payload.pageChanged) {
        bus.emit('canvas:background-changed', { reason: payload.reason });
      } else {
        bus.emit('history:sync-ui', payload);
        for (const id of payload.affectedNodeIds || []) {
          const node = state.engine.getNode(id);
          if (node) {
            bus.emit('node:preview-updated', { id, node });
          }
        }
      }
      if (payload.structureChanged || payload.command?.type === HISTORY_COMMAND_TYPES.PROTOTYPE_CHANGE || payload.command?.metadata?.prototypeChanged) {
        bus.emit('prototype:changed', { source: 'history', reason: payload.reason });
      }
    }
  });

  initButtons();
  initTooltips({ bus });
  initPanelSections();
  const tabsApi = initTabs({ bus });
  initModal({ bus });
  initWorkspacePanels({ state, bus });
  initToolbar({ state, bus });
  initCustomSelects({ bus });
  initCustomDropdowns({ bus });
  initSidebar({ state, bus, historyOps, maskOps, componentOps, pageOps });
  initInspector({ state, bus, propertyOps, historyOps, getActivePage, getSelectedNodes });
  initContextMenu({ state, bus });
  initViewport({ state, bus });
  state.prototypeOverlay = initPrototypeOverlay({ state, bus, historyOps });
  initPrototypePanel({ state, bus, historyOps });
  initPrototypePreview({ state, bus });
  initExportPanel({ state, bus });
  initShareDialog({ state, bus });
  initGraphicsInspector({ state, bus, graphicsOps });
  initComponentInspector({ state, bus, componentOps });
  state.imageImporter = initImageImporter({ state, bus, imageImportOps });
  state.clipboardController = initClipboard({
    state,
    bus,
    clipboardOps,
    imageImporter: state.imageImporter,
  });
  initKeyboardShortcuts({ state, bus });
  state.developerOverlay = initDeveloperOverlay({ state, bus });
  state.developerPanel = initDeveloperPanel({ state, bus, devOverlay: state.developerOverlay });
  state.modeController = initModeController({ state, bus });
  bus.on('tabs:changed', ({ group, tabId }) => {
    if (group === 'inspector') {
      state.activeInspectorTab = tabId;
      state.activeEditorMode = tabId === 'prototype' ? 'prototype' : 'design';
      bus.emit('mode:changed', { mode: state.activeEditorMode });
    }
  });
  state.autosave = initAutosave({ state, bus });
  state.thumbnailSync = initThumbnailSync({ state, bus });
  state.webToFrame = initWebToFrame({ state, bus, tabsApi });
  state.fontManager = initFontManager({ state, bus });
  state.demoSwitcher = initDemoSwitcher({ state, bus });

  if (state.workspaceBackend.isDemoMode()) {
    const bannerEl = document.querySelector('[data-demo-notice-banner]');
    const dismissBtn = document.querySelector('[data-action="demo-banner-dismiss"]');
    if (bannerEl) {
      void state.workspaceBackend.getBannerDismissed().then((dismissed) => {
        if (!dismissed) bannerEl.hidden = false;
      });
      dismissBtn?.addEventListener('click', () => {
        bannerEl.hidden = true;
        void state.workspaceBackend.setBannerDismissed(true);
      });
    }
  }

  document.addEventListener('click', (e) => {
    const fontTrigger = e.target?.closest?.('[data-action="open-font-manager"], [data-menu-action="open-font-manager"]');
    if (fontTrigger) {
      e.preventDefault();
      bus.emit('action:open-font-manager');
      return;
    }
    const demoTrigger = e.target?.closest?.('[data-action="open-demo-switcher"], [data-menu-action="open-demo-switcher"]');
    if (demoTrigger) {
      e.preventDefault();
      bus.emit('action:open-demo-switcher');
    }
  });

  const loadDocFonts = () => {
    void state.workspaceBackend.loadCurrentDocumentFonts();
  };
  loadDocFonts();
  bus.on('fonts:updated', () => loadDocFonts());
  bus.on('menu:action', ({ action } = {}) => {
    if (action === 'open-font-manager') {
      bus.emit('action:open-font-manager');
    } else if (action === 'open-demo-switcher') {
      bus.emit('action:open-demo-switcher');
    } else if (action === 'export-demo-package') {
      bus.emit('action:export-demo-package');
    } else if (action === 'import-demo-package') {
      bus.emit('action:import-demo-package');
    }
  });

  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    bus.emit('health:updated', {
      ok: res.ok && data.status === 'ok',
      appVersion: data.appVersion ?? data.version ?? null,
    });
  } catch {
    bus.emit('health:updated', { ok: false, appVersion: null });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  void bootstrap();
});
