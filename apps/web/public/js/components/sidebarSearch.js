import {
  closeActiveDropdownOverlay,
  positionFloatingOverlay,
} from './dropdown.js';

const DEFAULT_FILTERS = Object.freeze([
  Object.freeze({ id: 'all', label: 'All', icon: 'ico-filter-all' }),
  Object.freeze({ id: 'text', label: 'Text', icon: 'ico-text' }),
  Object.freeze({ id: 'frame-group', label: 'Frame / Group', icon: 'ico-frame' }),
  Object.freeze({ id: 'component', label: 'Component', icon: 'ico-component' }),
  Object.freeze({ id: 'instance', label: 'Instance', icon: 'ico-instance' }),
  Object.freeze({ id: 'image', label: 'Image', icon: 'ico-image' }),
  Object.freeze({ id: 'shape', label: 'Shape', icon: 'ico-shape-filter' }),
  Object.freeze({ id: 'other', label: 'Other', icon: 'ico-other' }),
]);

const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFAULT_DEBOUNCE_MS = 120;

function createSvgIcon(iconId, className = 'icon icon-xs') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#${iconId}`);
  svg.appendChild(use);
  return svg;
}

function setSvgUseHref(containerEl, iconId) {
  if (!containerEl) return;
  const useEl = containerEl.tagName?.toLowerCase?.() === 'use'
    ? containerEl
    : containerEl.querySelector?.('use');
  if (useEl) {
    useEl.setAttribute('href', `#${iconId}`);
  }
}

function getEventTarget(event) {
  if (!event || !event.target) return null;
  if (typeof Element !== 'undefined') {
    return event.target instanceof Element ? event.target : null;
  }
  return typeof event.target === 'object' ? event.target : null;
}

function isResultCurrentlySelected(state, getActivePage, item) {
  if (!item) return false;
  if (item.kind === 'page') {
    return getActivePage?.(state)?.id === item.pageId;
  }
  if (state?.selectionEngine) {
    return state.selectionEngine.isSelected(item.nodeId);
  }
  return state?.selectedLayerId === item.nodeId;
}

function buildChipElement({ key, label, removeLabel }) {
  const chip = document.createElement('span');
  chip.className = 'sidebar-search-chip';
  chip.dataset.searchChip = key;

  const text = document.createElement('span');
  text.className = 'sidebar-search-chip-label';
  text.textContent = label;
  chip.appendChild(text);

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'sidebar-search-chip-remove';
  removeBtn.dataset.searchChipRemove = key;
  removeBtn.setAttribute('aria-label', removeLabel);
  removeBtn.appendChild(createSvgIcon('ico-close', 'icon icon-xs'));
  chip.appendChild(removeBtn);

  return chip;
}

function buildResultElement(item, index, isSelected) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sidebar-search-result-item';
  if (item.category === 'component' || item.nodeType === 'COMPONENT') {
    btn.classList.add('is-component-node');
  }
  if (item.category === 'instance' || item.nodeType === 'INSTANCE') {
    btn.classList.add('is-instance-node');
  }
  if (item.hidden) {
    btn.classList.add('is-node-hidden');
  }
  if (item.locked) {
    btn.classList.add('is-node-locked');
  }
  if (isSelected) {
    btn.classList.add('is-selected');
  }

  btn.dataset.searchResultIndex = String(index);
  btn.dataset.searchResultKind = item.kind;
  btn.dataset.searchResultPageId = item.pageId || '';
  if (item.nodeId) {
    btn.dataset.searchResultNodeId = item.nodeId;
  }
  btn.setAttribute('role', 'option');
  btn.setAttribute('aria-selected', String(Boolean(isSelected)));

  const icon = createSvgIcon(item.icon || 'ico-rect', 'icon icon-sm sidebar-search-result-icon');
  btn.appendChild(icon);

  const content = document.createElement('div');
  content.className = 'sidebar-search-result-content';

  const top = document.createElement('div');
  top.className = 'sidebar-search-result-top';

  const nameEl = document.createElement('span');
  nameEl.className = 'sidebar-search-result-name';
  nameEl.textContent = item.name || 'Untitled';
  nameEl.setAttribute('title', item.name || 'Untitled');
  top.appendChild(nameEl);

  const typeBadge = document.createElement('span');
  typeBadge.className = 'sidebar-search-result-type';
  typeBadge.textContent = item.typeLabel || 'Layer';
  top.appendChild(typeBadge);

  content.appendChild(top);

  if (item.contextLabel) {
    const contextEl = document.createElement('span');
    contextEl.className = 'sidebar-search-result-context';
    contextEl.textContent = item.contextLabel;
    contextEl.setAttribute('title', item.contextLabel);
    content.appendChild(contextEl);
  }

  if (item.matchedSnippet) {
    const snippetEl = document.createElement('span');
    snippetEl.className = 'sidebar-search-result-snippet';
    snippetEl.textContent = item.matchedSnippet;
    snippetEl.setAttribute('title', item.matchedSnippet);
    content.appendChild(snippetEl);
  }

  btn.appendChild(content);
  return btn;
}

/**
 * Stage 14.7 Unified HF Frame Sidebar Search Controller
 * - Switches Pages header into full-width Search Mode (Find... + Settings/Filter Menu + X)
 * - Hides Pages & Layers content non-destructively while Search Mode is active
 * - Manages the Find-only 8-category filter + Match case + Whole words menu & removable active chips
 * - Searches across ALL pages, nested layers, text content, components, instances, images, shapes, & other nodes
 * - Never mutates Document Engine, History, or triggers Autosave during search/filtering
 */
export function initSidebarSearch({
  state,
  bus,
  pagesApi = null,
  layersApi = null,
  searchOps = null,
  getActivePage = null,
  commitPendingSessions = null,
  debounceMs = DEFAULT_DEBOUNCE_MS,
} = {}) {
  const SIDEBAR_SEARCH_FILTERS = searchOps?.SIDEBAR_SEARCH_FILTERS || DEFAULT_FILTERS;
  const normalizeSidebarSearchFilter = searchOps?.normalizeSidebarSearchFilter || ((id) => {
    const val = typeof id === 'string' ? id.trim().toLowerCase() : 'all';
    return SIDEBAR_SEARCH_FILTERS.some((f) => f.id === val) ? val : 'all';
  });
  const getSidebarSearchFilterMeta = searchOps?.getSidebarSearchFilterMeta || ((id) => {
    const norm = normalizeSidebarSearchFilter(id);
    return SIDEBAR_SEARCH_FILTERS.find((f) => f.id === norm) || SIDEBAR_SEARCH_FILTERS[0];
  });
  const getAncestorIds = searchOps?.getAncestorIds || ((engine, nodeId) => {
    const out = [];
    const visited = new Set([nodeId]);
    let cur = engine?.getNode?.(nodeId);
    while (cur && cur.parentId && !visited.has(cur.parentId)) {
      visited.add(cur.parentId);
      out.push(cur.parentId);
      cur = engine.getNode(cur.parentId);
    }
    return out;
  });
  const isEffectivelyHidden = searchOps?.isEffectivelyHidden || ((engine, nodeId) => Boolean(engine?.getNode?.(nodeId)?.visible === false));
  const isEffectivelyLocked = searchOps?.isEffectivelyLocked || ((engine, nodeId) => Boolean(engine?.getNode?.(nodeId)?.locked === true));
  const searchDocumentContent = searchOps?.searchDocumentContent || (() => ({
    query: '',
    filter: 'all',
    matchCase: false,
    wholeWords: false,
    totalCount: 0,
    results: [],
  }));

  const fileBodyEl = document.querySelector('[data-sidebar-file-body]');
  const pagesSectionEl = document.querySelector('[data-pages-section]');
  const pagesTriggerEl = document.querySelector('[data-pages-section-trigger]');
  const pagesBodyEl = document.querySelector('[data-pages-section-body]');
  const layersSectionEl = document.querySelector('[data-layers-section]');
  const searchToggleBtn = document.querySelector('[data-action="toggle-page-search"]');
  const addPageBtn = document.querySelector('[data-action="add-page"]');
  const searchInputWrapEl = document.querySelector('[data-sidebar-search-input-wrap]');
  const searchInputEl = document.querySelector('[data-sidebar-search-input]');
  const searchClearBtn = document.querySelector('[data-action="clear-sidebar-search"]');
  const searchChipsEl = document.querySelector('[data-sidebar-search-chips]');
  const searchPanelEl = document.querySelector('[data-sidebar-search-panel]');

  const filterMenuEl = document.querySelector('[data-search-filter-menu]');
  const searchMetaEl = document.querySelector('[data-sidebar-search-meta]');
  const searchCountEl = document.querySelector('[data-sidebar-search-count]');
  const initialStateEl = document.querySelector('[data-sidebar-search-initial]');
  const emptyStateEl = document.querySelector('[data-sidebar-search-empty]');
  const emptyTitleEl = document.querySelector('[data-sidebar-search-empty-title]');
  const emptyDescEl = document.querySelector('[data-sidebar-search-empty-desc]');
  const resultsEl = document.querySelector('[data-sidebar-search-results]');

  const hasSearchDom = Boolean(searchPanelEl && searchInputWrapEl && searchInputEl);

  let searchModeOpen = false;
  let filterMenuOpen = false;
  let activeFilter = 'all';
  let matchCase = false;
  let wholeWords = false;
  let currentQuery = '';
  let lastResults = [];
  let debounceTimer = null;
  let isEmittingCloseAll = false;

  function clearDebounce() {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  }

  function getMenuItems() {
    if (!filterMenuEl) return [];
    const selector = '[data-search-mode-item], [data-search-filter-option], [data-search-option-toggle]';
    return typeof filterMenuEl.querySelectorAll === 'function'
      ? Array.from(filterMenuEl.querySelectorAll(selector))
      : [];
  }

  function getFilterOptions() {
    if (!filterMenuEl) return [];
    return Array.from(filterMenuEl.querySelectorAll('[data-search-filter-option]'));
  }

  function getResultButtons() {
    if (!resultsEl) return [];
    return Array.from(resultsEl.querySelectorAll('[data-search-result-index]'));
  }

  function hasNonDefaultCriteria() {
    return activeFilter !== 'all' || matchCase || wholeWords;
  }

  function syncActionButtonsUI() {
    if (searchToggleBtn) {
      if (searchModeOpen) {
        setSvgUseHref(searchToggleBtn, 'ico-settings');
        searchToggleBtn.disabled = false;
        searchToggleBtn.setAttribute('aria-disabled', 'false');
        searchToggleBtn.setAttribute('aria-pressed', String(filterMenuOpen));
        searchToggleBtn.setAttribute('aria-haspopup', 'menu');
        searchToggleBtn.setAttribute('aria-controls', 'sidebar-search-filter-menu');
        searchToggleBtn.setAttribute('aria-expanded', String(filterMenuOpen));
        searchToggleBtn.classList.toggle('is-active', filterMenuOpen);
        searchToggleBtn.classList.toggle('has-active-filters', hasNonDefaultCriteria());
        searchToggleBtn.setAttribute('aria-label', 'Find options and filters');
        searchToggleBtn.dataset.tooltip = 'Find options';
      } else {
        setSvgUseHref(searchToggleBtn, 'ico-search');
        searchToggleBtn.classList.remove('is-active', 'has-active-filters');
        searchToggleBtn.disabled = false;
        searchToggleBtn.setAttribute('aria-disabled', 'false');
        searchToggleBtn.setAttribute('aria-pressed', 'false');
        searchToggleBtn.removeAttribute('aria-haspopup');
        searchToggleBtn.setAttribute('aria-controls', 'sidebar-search-panel');
        searchToggleBtn.setAttribute('aria-expanded', 'false');
        searchToggleBtn.setAttribute('aria-label', 'Search document');
        searchToggleBtn.dataset.tooltip = 'Search';
      }
      bus?.emit?.('tooltip:refresh', { target: searchToggleBtn });
    }

    if (addPageBtn) {
      if (searchModeOpen) {
        setSvgUseHref(addPageBtn, 'ico-close');
        addPageBtn.setAttribute('aria-label', 'Close search');
        addPageBtn.dataset.tooltip = 'Close search';
      } else {
        setSvgUseHref(addPageBtn, 'ico-plus');
        addPageBtn.setAttribute('aria-label', 'Add page');
        addPageBtn.dataset.tooltip = 'Add page';
      }
      bus?.emit?.('tooltip:refresh', { target: addPageBtn });
    }
  }

  function renderActiveChips() {
    if (!searchChipsEl) return;

    const chips = [];
    if (searchModeOpen) {
      if (activeFilter !== 'all') {
        const meta = getSidebarSearchFilterMeta(activeFilter);
        chips.push({
          key: 'filter',
          label: meta.label,
          removeLabel: `Remove ${meta.label} filter`,
        });
      }
      if (matchCase) {
        chips.push({
          key: 'matchCase',
          label: 'Match case',
          removeLabel: 'Disable Match case',
        });
      }
      if (wholeWords) {
        chips.push({
          key: 'wholeWords',
          label: 'Whole words',
          removeLabel: 'Disable Whole words',
        });
      }
    }

    searchChipsEl.replaceChildren?.();
    if (chips.length === 0) {
      searchChipsEl.hidden = true;
      return;
    }

    for (const chipData of chips) {
      searchChipsEl.appendChild(buildChipElement(chipData));
    }
    searchChipsEl.hidden = false;
  }

  function syncFilterUI() {
    const findModeEl = filterMenuEl?.querySelector?.('[data-search-mode-item="find"]');
    if (findModeEl) {
      findModeEl.classList.add('is-active');
      findModeEl.setAttribute('aria-checked', 'true');
    }

    for (const optionEl of getFilterOptions()) {
      const optId = optionEl.dataset.searchFilterOption;
      const isActive = optId === activeFilter;
      optionEl.classList.toggle('is-active', isActive);
      optionEl.setAttribute('aria-checked', String(isActive));
    }

    const matchCaseEl = filterMenuEl?.querySelector?.('[data-search-option-toggle="matchCase"]');
    if (matchCaseEl) {
      matchCaseEl.classList.toggle('is-active', matchCase);
      matchCaseEl.setAttribute('aria-checked', String(matchCase));
    }

    const wholeWordsEl = filterMenuEl?.querySelector?.('[data-search-option-toggle="wholeWords"]');
    if (wholeWordsEl) {
      wholeWordsEl.classList.toggle('is-active', wholeWords);
      wholeWordsEl.setAttribute('aria-checked', String(wholeWords));
    }

    if (searchToggleBtn && searchModeOpen) {
      searchToggleBtn.classList.toggle('has-active-filters', hasNonDefaultCriteria());
    }

    renderActiveChips();
  }

  function syncResultsSelectionHighlight() {
    for (const btn of getResultButtons()) {
      const idx = Number(btn.dataset.searchResultIndex);
      const item = lastResults[idx];
      if (!item) continue;
      const selected = isResultCurrentlySelected(state, getActivePage, item);
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-selected', String(selected));
    }
  }

  function renderSearchResults() {
    if (!hasSearchDom) return;

    const trimmed = currentQuery.trim();
    if (searchClearBtn) {
      searchClearBtn.hidden = currentQuery.length === 0;
    }

    if (!trimmed) {
      lastResults = [];
      resultsEl?.replaceChildren?.();
      if (initialStateEl) initialStateEl.hidden = false;
      if (emptyStateEl) emptyStateEl.hidden = true;
      if (resultsEl) resultsEl.hidden = true;
      if (searchMetaEl) searchMetaEl.hidden = true;
      if (searchCountEl) {
        searchCountEl.textContent = '';
        searchCountEl.hidden = true;
      }
      return;
    }

    const searchRes = searchDocumentContent({
      documentEngine: state?.engine,
      documentId: state?.documentId,
      query: trimmed,
      filter: activeFilter,
      matchCase,
      wholeWords,
      projectAssets: state?.projectAssets || [],
      limit: 200,
    });

    lastResults = searchRes.results;

    if (searchRes.results.length === 0) {
      resultsEl?.replaceChildren?.();
      if (initialStateEl) initialStateEl.hidden = true;
      if (resultsEl) resultsEl.hidden = true;
      if (emptyStateEl) emptyStateEl.hidden = false;
      if (emptyTitleEl) {
        emptyTitleEl.textContent = `No results for "${trimmed}"`;
      }
      if (emptyDescEl) {
        const meta = getSidebarSearchFilterMeta(activeFilter);
        if (activeFilter !== 'all') {
          emptyDescEl.textContent = `No matches in ${meta.label}. Try another keyword or clear active filters.`;
        } else if (matchCase || wholeWords) {
          emptyDescEl.textContent = 'No exact matches found with the active search options.';
        } else {
          emptyDescEl.textContent = 'No pages, layers, text, components, images, or shapes matched across this document.';
        }
      }
      if (searchMetaEl) searchMetaEl.hidden = true;
      if (searchCountEl) {
        searchCountEl.textContent = '0';
        searchCountEl.hidden = true;
      }
      return;
    }

    if (initialStateEl) initialStateEl.hidden = true;
    if (emptyStateEl) emptyStateEl.hidden = true;
    if (resultsEl) {
      resultsEl.hidden = false;
      resultsEl.replaceChildren();
      const frag = typeof document.createDocumentFragment === 'function'
        ? document.createDocumentFragment()
        : resultsEl;

      searchRes.results.forEach((item, idx) => {
        const isSelected = isResultCurrentlySelected(state, getActivePage, item);
        const rowEl = buildResultElement(item, idx, isSelected);
        if (frag === resultsEl) {
          resultsEl.appendChild(rowEl);
        } else {
          frag.appendChild(rowEl);
        }
      });

      if (frag !== resultsEl) {
        resultsEl.appendChild(frag);
      }
    }

    if (searchMetaEl) searchMetaEl.hidden = false;
    if (searchCountEl) {
      const countText = searchRes.totalCount > searchRes.results.length
        ? `${searchRes.results.length} of ${searchRes.totalCount}`
        : `${searchRes.totalCount} result${searchRes.totalCount === 1 ? '' : 's'}`;
      searchCountEl.textContent = countText;
      searchCountEl.hidden = false;
    }
  }

  function executeSearch() {
    clearDebounce();
    renderSearchResults();
  }

  function scheduleSearch() {
    clearDebounce();
    if (!currentQuery.trim() || debounceMs <= 0) {
      renderSearchResults();
      return;
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      if (searchModeOpen) {
        renderSearchResults();
      }
    }, debounceMs);
  }

  function repositionFilterMenu() {
    if (!filterMenuOpen || !searchToggleBtn || !filterMenuEl) return;
    filterMenuEl.classList.add('is-fixed');
    positionFloatingOverlay(searchToggleBtn, filterMenuEl, {
      align: 'start',
      minWidth: 186,
      maxAllowedHeight: 400,
    });
  }

  function closeFilterMenu({ restoreFocus = false } = {}) {
    if (!filterMenuOpen && filterMenuEl?.hidden !== false) {
      return false;
    }
    filterMenuOpen = false;
    if (filterMenuEl) {
      filterMenuEl.hidden = true;
      filterMenuEl.classList.remove('is-fixed');
      if (filterMenuEl.style) {
        filterMenuEl.style.left = '';
        filterMenuEl.style.top = '';
        filterMenuEl.style.maxHeight = '';
      }
      if (filterMenuEl.dataset) {
        delete filterMenuEl.dataset.placement;
      }
    }
    syncActionButtonsUI();
    if (restoreFocus) {
      searchToggleBtn?.focus?.();
    }
    return true;
  }

  function openFilterMenu({ focusActive = false } = {}) {
    if (!filterMenuEl || !searchToggleBtn || !searchModeOpen) return false;

    isEmittingCloseAll = true;
    try {
      closeActiveDropdownOverlay({ restoreFocus: false });
      if (typeof CustomEvent === 'function' && typeof document.dispatchEvent === 'function') {
        document.dispatchEvent(new CustomEvent('hf-fig:overlay-close-all', {
          detail: { source: 'sidebar-search' },
        }));
      }
      bus?.emit?.('overlay:close-all');
    } finally {
      isEmittingCloseAll = false;
    }

    filterMenuOpen = true;
    filterMenuEl.hidden = false;
    syncActionButtonsUI();
    repositionFilterMenu();

    if (focusActive) {
      const options = getFilterOptions();
      const activeOpt = options.find((el) => el.dataset.searchFilterOption === activeFilter)
        || getMenuItems()[0];
      activeOpt?.focus?.();
    }
    return true;
  }

  function toggleFilterMenu({ focusActive = false } = {}) {
    if (!searchModeOpen) return false;
    if (filterMenuOpen) {
      return closeFilterMenu({ restoreFocus: false });
    }
    return openFilterMenu({ focusActive });
  }

  function setFilter(nextFilterId, { closeMenu = true, restoreFocus = false } = {}) {
    activeFilter = normalizeSidebarSearchFilter(nextFilterId);
    syncFilterUI();
    if (closeMenu) {
      closeFilterMenu({ restoreFocus });
    }
    if (searchModeOpen) {
      executeSearch();
    }
    return activeFilter;
  }

  function setMatchCase(nextValue, { closeMenu = false, restoreFocus = false } = {}) {
    matchCase = Boolean(nextValue);
    syncFilterUI();
    if (closeMenu) {
      closeFilterMenu({ restoreFocus });
    }
    if (searchModeOpen) {
      executeSearch();
    }
    return matchCase;
  }

  function setWholeWords(nextValue, { closeMenu = false, restoreFocus = false } = {}) {
    wholeWords = Boolean(nextValue);
    syncFilterUI();
    if (closeMenu) {
      closeFilterMenu({ restoreFocus });
    }
    if (searchModeOpen) {
      executeSearch();
    }
    return wholeWords;
  }

  function toggleMatchCase(opts = {}) {
    return setMatchCase(!matchCase, opts);
  }

  function toggleWholeWords(opts = {}) {
    return setWholeWords(!wholeWords, opts);
  }

  function setQuery(nextQuery, { immediate = false } = {}) {
    currentQuery = typeof nextQuery === 'string' ? nextQuery : String(nextQuery ?? '');
    if (searchInputEl && searchInputEl.value !== currentQuery) {
      searchInputEl.value = currentQuery;
    }
    if (immediate) {
      executeSearch();
    } else {
      scheduleSearch();
    }
  }

  function clearQuery({ focusInput = false } = {}) {
    setQuery('', { immediate: true });
    if (focusInput) {
      searchInputEl?.focus?.();
    }
  }

  function open({ focusInput = true } = {}) {
    if (!hasSearchDom || searchModeOpen) return false;

    closeFilterMenu({ restoreFocus: false });
    searchModeOpen = true;

    fileBodyEl?.classList.add('is-search-mode');
    pagesSectionEl?.classList.add('is-search-mode');

    if (pagesTriggerEl) pagesTriggerEl.hidden = true;
    if (pagesBodyEl) pagesBodyEl.hidden = true;
    if (layersSectionEl) layersSectionEl.hidden = true;
    if (searchInputWrapEl) searchInputWrapEl.hidden = false;
    if (searchPanelEl) searchPanelEl.hidden = false;

    syncActionButtonsUI();
    syncFilterUI();
    executeSearch();

    if (focusInput) {
      searchInputEl?.focus?.();
      searchInputEl?.select?.();
    }

    bus?.emit?.('sidebar:search-mode-changed', { active: true });
    return true;
  }

  function close({ restoreFocus = false } = {}) {
    if (!hasSearchDom || !searchModeOpen) return false;

    clearDebounce();
    closeFilterMenu({ restoreFocus: false });
    searchModeOpen = false;
    currentQuery = '';
    activeFilter = 'all';
    matchCase = false;
    wholeWords = false;
    lastResults = [];

    if (searchInputEl) {
      searchInputEl.value = '';
    }
    if (searchClearBtn) {
      searchClearBtn.hidden = true;
    }
    resultsEl?.replaceChildren?.();

    fileBodyEl?.classList.remove('is-search-mode');
    pagesSectionEl?.classList.remove('is-search-mode');

    if (searchInputWrapEl) searchInputWrapEl.hidden = true;
    if (searchPanelEl) searchPanelEl.hidden = true;
    if (pagesTriggerEl) pagesTriggerEl.hidden = false;
    if (pagesBodyEl) pagesBodyEl.hidden = false;
    if (layersSectionEl) layersSectionEl.hidden = false;

    syncActionButtonsUI();
    syncFilterUI();

    const primarySelectedId = state?.selectionEngine?.getPrimarySelectedNodeId?.() || null;
    if (primarySelectedId && typeof layersApi?.revealLayer === 'function') {
      layersApi.revealLayer(primarySelectedId, { expandAncestors: true, scroll: true });
    } else {
      layersApi?.syncTree?.();
    }

    if (restoreFocus) {
      searchToggleBtn?.focus?.();
    }

    bus?.emit?.('sidebar:search-mode-changed', { active: false });
    return true;
  }

  function navigateToResult(item) {
    if (!item || !state?.engine) return false;

    if (typeof commitPendingSessions === 'function') {
      commitPendingSessions(state);
    }

    if (item.kind === 'page') {
      if (item.pageId) {
        pagesApi?.switchToPage?.(item.pageId);
      }
      syncResultsSelectionHighlight();
      return true;
    }

    const targetNode = item.nodeId ? state.engine.getNode(item.nodeId) : null;
    if (!targetNode) return false;

    if (item.pageId) {
      const currentActivePage = getActivePage?.(state);
      if (currentActivePage?.id !== item.pageId) {
        pagesApi?.switchToPage?.(item.pageId);
      }
    }

    const ancestorIds = getAncestorIds(state.engine, targetNode.id);
    if (state.expandedIds) {
      for (const aid of ancestorIds) {
        state.expandedIds.add(aid);
      }
    }

    if (typeof layersApi?.revealLayer === 'function') {
      layersApi.revealLayer(targetNode.id, { expandAncestors: true, scroll: true });
    } else {
      layersApi?.renderTree?.();
    }

    const hidden = isEffectivelyHidden(state.engine, targetNode.id);
    const locked = isEffectivelyLocked(state.engine, targetNode.id);

    if (locked) {
      bus?.emit?.('toast:show', { message: 'Layer is locked — revealed in Layers' });
    } else if (hidden) {
      bus?.emit?.('toast:show', { message: 'Layer is hidden — revealed in Layers' });
    } else if (state.selectionEngine) {
      state.selectionEngine.select(targetNode.id);
    } else {
      bus?.emit?.('selection:select', { id: targetNode.id });
    }

    layersApi?.syncTree?.();
    bus?.emit?.('search:navigate', {
      pageId: item.pageId || targetNode.pageId,
      nodeId: targetNode.id,
      selectable: !hidden && !locked,
    });
    syncResultsSelectionHighlight();
    return true;
  }

  function onInput() {
    currentQuery = searchInputEl?.value || '';
    scheduleSearch();
  }

  function onInputKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (filterMenuOpen) {
        closeFilterMenu({ restoreFocus: false });
        return;
      }
      if (currentQuery.length > 0) {
        clearQuery({ focusInput: true });
      } else {
        close({ restoreFocus: true });
      }
      return;
    }

    if (event.key === 'ArrowDown' && lastResults.length > 0) {
      const firstResultBtn = getResultButtons()[0];
      if (firstResultBtn) {
        event.preventDefault();
        firstResultBtn.focus?.();
      }
    }
  }

  function onClearClick(event) {
    event?.stopPropagation?.();
    clearQuery({ focusInput: true });
  }

  function onChipsClick(event) {
    const targetEl = getEventTarget(event);
    const removeBtn = targetEl?.closest?.('[data-search-chip-remove]');
    if (!removeBtn) return;
    event.stopPropagation();
    const key = removeBtn.dataset.searchChipRemove;
    if (key === 'filter') {
      setFilter('all', { closeMenu: false });
    } else if (key === 'matchCase') {
      setMatchCase(false);
    } else if (key === 'wholeWords') {
      setWholeWords(false);
    }
    searchInputEl?.focus?.();
  }

  function onSearchToggleKeyDown(event) {
    if (!searchModeOpen) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!filterMenuOpen) {
        event.preventDefault();
        openFilterMenu({ focusActive: true });
      }
    } else if (event.key === 'Escape' && filterMenuOpen) {
      event.preventDefault();
      event.stopPropagation();
      closeFilterMenu({ restoreFocus: true });
    } else if (event.key === 'Tab' && filterMenuOpen) {
      closeFilterMenu({ restoreFocus: false });
    }
  }

  function onFilterMenuClick(event) {
    const targetEl = getEventTarget(event);
    const modeEl = targetEl?.closest?.('[data-search-mode-item]');
    if (modeEl) {
      event.stopPropagation();
      closeFilterMenu({ restoreFocus: false });
      return;
    }

    const optionEl = targetEl?.closest?.('[data-search-filter-option]');
    if (optionEl) {
      event.stopPropagation();
      setFilter(optionEl.dataset.searchFilterOption, {
        closeMenu: true,
        restoreFocus: false,
      });
      return;
    }

    const toggleEl = targetEl?.closest?.('[data-search-option-toggle]');
    if (toggleEl) {
      event.stopPropagation();
      const optionKey = toggleEl.dataset.searchOptionToggle;
      if (optionKey === 'matchCase') {
        toggleMatchCase({ closeMenu: true, restoreFocus: false });
      } else if (optionKey === 'wholeWords') {
        toggleWholeWords({ closeMenu: true, restoreFocus: false });
      }
    }
  }

  function onFilterMenuKeyDown(event) {
    const items = getMenuItems();
    if (items.length === 0) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeFilterMenu({ restoreFocus: true });
      }
      return;
    }

    const currentIdx = items.indexOf(document.activeElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[currentIdx < 0 ? 0 : (currentIdx + 1) % items.length]?.focus?.();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[currentIdx <= 0 ? items.length - 1 : currentIdx - 1]?.focus?.();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus?.();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus?.();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeFilterMenu({ restoreFocus: true });
    } else if (event.key === 'Tab') {
      closeFilterMenu({ restoreFocus: false });
    }
  }

  function onResultsClick(event) {
    const targetEl = getEventTarget(event);
    const rowBtn = targetEl?.closest?.('[data-search-result-index]');
    if (!rowBtn) return;
    const index = Number(rowBtn.dataset.searchResultIndex);
    const item = Number.isInteger(index) ? lastResults[index] : null;
    if (item) {
      navigateToResult(item);
    }
  }

  function onResultsKeyDown(event) {
    const targetEl = getEventTarget(event);
    const rowBtn = targetEl?.closest?.('[data-search-result-index]');
    if (!rowBtn) return;
    const buttons = getResultButtons();
    const idx = buttons.indexOf(rowBtn);
    if (idx === -1) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      buttons[Math.min(buttons.length - 1, idx + 1)]?.focus?.();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (idx === 0) {
        searchInputEl?.focus?.();
      } else {
        buttons[idx - 1]?.focus?.();
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeFilterMenu({ restoreFocus: false });
      searchInputEl?.focus?.();
    }
  }

  function onDocumentPointerDown(event) {
    if (!filterMenuOpen) return;
    const target = event?.target;
    if (target && (filterMenuEl?.contains?.(target) || searchToggleBtn?.contains?.(target))) {
      return;
    }
    closeFilterMenu({ restoreFocus: false });
  }

  function onDocumentKeyDown(event) {
    if (event.key === 'Escape' && filterMenuOpen) {
      event.preventDefault();
      event.stopPropagation();
      closeFilterMenu({ restoreFocus: true });
    }
  }

  function onOverlayCloseAllEvent(event) {
    if (isEmittingCloseAll) return;
    if (event?.detail?.source === 'sidebar-search') return;
    closeFilterMenu({ restoreFocus: false });
  }

  function onWindowResize() {
    if (filterMenuOpen) repositionFilterMenu();
  }

  function onWindowScroll(event) {
    if (!filterMenuOpen) return;
    const target = event?.target;
    if (target && target !== document && filterMenuEl?.contains?.(target)) {
      return;
    }
    repositionFilterMenu();
  }

  if (hasSearchDom) {
    searchInputEl?.addEventListener('input', onInput);
    searchInputEl?.addEventListener('keydown', onInputKeyDown);
    searchClearBtn?.addEventListener('click', onClearClick);
    searchChipsEl?.addEventListener('click', onChipsClick);
    searchToggleBtn?.addEventListener('keydown', onSearchToggleKeyDown);
    filterMenuEl?.addEventListener('click', onFilterMenuClick);
    filterMenuEl?.addEventListener('keydown', onFilterMenuKeyDown);
    resultsEl?.addEventListener('click', onResultsClick);
    resultsEl?.addEventListener('keydown', onResultsKeyDown);

    document.addEventListener?.('pointerdown', onDocumentPointerDown, true);
    document.addEventListener?.('keydown', onDocumentKeyDown, true);
    document.addEventListener?.('hf-fig:overlay-close-all', onOverlayCloseAllEvent);
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', onWindowResize);
      window.addEventListener('scroll', onWindowScroll, true);
    }
  }

  const refreshIfOpen = () => {
    if (!searchModeOpen) return;
    if (currentQuery.trim()) {
      renderSearchResults();
    } else {
      syncResultsSelectionHighlight();
    }
  };

  const unsubscribers = [
    bus?.on?.('overlay:close-all', () => {
      if (!isEmittingCloseAll) {
        closeFilterMenu({ restoreFocus: false });
      }
    }),
    bus?.on?.('tabs:changed', () => {
      closeFilterMenu({ restoreFocus: false });
    }),
    bus?.on?.('selection:select', () => {
      if (searchModeOpen) syncResultsSelectionHighlight();
    }),
    bus?.on?.('selection:changed', (payload) => {
      const reason = payload?.reason;
      if (reason === 'move:update' || reason === 'resize:update' || reason === 'rotate:update') {
        return;
      }
      if (searchModeOpen) syncResultsSelectionHighlight();
    }),
    bus?.on?.('layer:structure-changed', refreshIfOpen),
    bus?.on?.('layer:renamed', refreshIfOpen),
    bus?.on?.('layer:updated', refreshIfOpen),
    bus?.on?.('node:text-changed', refreshIfOpen),
    bus?.on?.('page:changed', refreshIfOpen),
    bus?.on?.('page:renamed', refreshIfOpen),
    bus?.on?.('history:applied', refreshIfOpen),
  ].filter(Boolean);

  syncActionButtonsUI();
  syncFilterUI();

  return {
    isOpen: () => searchModeOpen,
    isFilterMenuOpen: () => filterMenuOpen,
    getQuery: () => currentQuery,
    getFilter: () => activeFilter,
    getMatchCase: () => matchCase,
    getWholeWords: () => wholeWords,
    getSupportedFilters: () => SIDEBAR_SEARCH_FILTERS,
    getResults: () => [...lastResults],
    open,
    close,
    setQuery,
    clearQuery,
    openFilterMenu,
    closeFilterMenu,
    toggleFilterMenu,
    setFilter,
    setMatchCase,
    setWholeWords,
    toggleMatchCase,
    toggleWholeWords,
    executeSearch,
    navigateToResult,
    destroy() {
      clearDebounce();
      if (hasSearchDom) {
        searchInputEl?.removeEventListener('input', onInput);
        searchInputEl?.removeEventListener('keydown', onInputKeyDown);
        searchClearBtn?.removeEventListener('click', onClearClick);
        searchChipsEl?.removeEventListener('click', onChipsClick);
        searchToggleBtn?.removeEventListener('keydown', onSearchToggleKeyDown);
        filterMenuEl?.removeEventListener('click', onFilterMenuClick);
        filterMenuEl?.removeEventListener('keydown', onFilterMenuKeyDown);
        resultsEl?.removeEventListener('click', onResultsClick);
        resultsEl?.removeEventListener('keydown', onResultsKeyDown);

        document.removeEventListener?.('pointerdown', onDocumentPointerDown, true);
        document.removeEventListener?.('keydown', onDocumentKeyDown, true);
        document.removeEventListener?.('hf-fig:overlay-close-all', onOverlayCloseAllEvent);
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
          window.removeEventListener('resize', onWindowResize);
          window.removeEventListener('scroll', onWindowScroll, true);
        }
      }
      for (const unsub of unsubscribers) {
        if (typeof unsub === 'function') unsub();
      }
    },
  };
}
