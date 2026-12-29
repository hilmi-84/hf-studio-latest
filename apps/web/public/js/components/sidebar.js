import {
  getActivePage,
  getNodeIconId,
  getPages,
} from '../core/state.js';
import {
  SIDEBAR_SEARCH_FILTERS,
  computeLayerDropPlan,
  executeLayerDrop,
  getAncestorIds,
  getSidebarSearchFilterMeta,
  isAncestorHidden,
  isAncestorLocked,
  isCroppableImageNode,
  isEffectivelyHidden,
  isEffectivelyLocked,
  normalizeSidebarSearchFilter,
  searchDocumentContent,
  validateLayerName,
} from '/packages/editor-core/src/index.js';
import { initLayersPanel } from './layersPanel.js';
import { initPagesPanel } from './pagesPanel.js';

export function initSidebar({ state, bus, historyOps = null, maskOps = null, componentOps = null, pageOps = null }) {
  const sidebarEl = document.querySelector('[data-component="left-sidebar"]');
  const assetFilterInput = document.querySelector('[data-action="filter-assets"]');
  const assetCards = document.querySelectorAll('[data-asset-name]');

  const layersApi = initLayersPanel({
    state,
    bus,
    getActivePage,
    getNodeIconId,
    layerOps: {
      computeLayerDropPlan,
      executeLayerDrop,
      isAncestorHidden,
      isAncestorLocked,
      isCroppableImageNode,
      isEffectivelyHidden,
      isEffectivelyLocked,
      validateLayerName,
    },
    historyOps,
    maskOps,
    componentOps,
  });

  const pagesApi = initPagesPanel({
    state,
    bus,
    pageOps,
    layersApi,
    searchOps: {
      SIDEBAR_SEARCH_FILTERS,
      getAncestorIds,
      getSidebarSearchFilterMeta,
      isEffectivelyHidden,
      isEffectivelyLocked,
      normalizeSidebarSearchFilter,
      searchDocumentContent,
    },
    getActivePage,
    getPages,
  });

  function syncSidebarCollapse() {
    if (!sidebarEl) return;
    const collapsed = Boolean(state.workspaceCollapsed);
    sidebarEl.classList.toggle('is-collapsed', collapsed);
  }

  if (assetFilterInput) {
    assetFilterInput.addEventListener('input', () => {
      const query = assetFilterInput.value.trim().toLowerCase();
      for (const card of assetCards) {
        const name = (card.dataset.assetName || '').toLowerCase();
        card.hidden = query !== '' && !name.includes(query);
      }
    });
  }

  bus.on('tabs:changed', ({ group, tabId }) => {
    if (group === 'leftnav' || group === 'sidebar') {
      state.activeSidebarTab = tabId;
    }
  });

  bus.on('workspace:layout-changed', () => {
    syncSidebarCollapse();
  });

  syncSidebarCollapse();
  pagesApi.syncPages();

  return {
    layersApi,
    pagesApi,
    syncPages: () => pagesApi.syncPages(),
    syncSidebarCollapse,
  };
}
