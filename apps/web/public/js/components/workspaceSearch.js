import {
  closeActiveDropdownOverlay,
  positionFloatingOverlay,
} from './dropdown.js';

const SEARCH_DEBOUNCE_MS = 120;
const SEARCH_LIMIT = 12;
const SVG_NS = 'http://www.w3.org/2000/svg';

function hasDom() {
  return typeof document !== 'undefined' && typeof window !== 'undefined';
}

function dispatchCloseOthers(source) {
  if (!hasDom() || typeof CustomEvent !== 'function') return;
  document.dispatchEvent(new CustomEvent('hf-fig:overlay-close-all', {
    detail: { source },
  }));
}

function createFolderIconSvg() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'ws-search-result-icon ws-search-result-icon--folder');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M2 4.25A1.25 1.25 0 0 1 3.25 3h2.8a1.25 1.25 0 0 1 .88.37l.94.93h4.88A1.25 1.25 0 0 1 14 5.55v6.2A1.25 1.25 0 0 1 12.75 13h-9.5A1.25 1.25 0 0 1 2 11.75v-7.5Z');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.3');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);

  return svg;
}

/**
 * Initializes the Files Workspace live search popup placed beneath the Account Dropdown.
 * Supports injectable `root`, `fetchImpl`, and `debounceMs` for deterministic unit testing.
 */
export function initWorkspaceSearch({
  root = null,
  fetchImpl = null,
  debounceMs = SEARCH_DEBOUNCE_MS,
} = {}) {
  if (!hasDom()) {
    return { open: () => {}, close: () => {}, destroy: () => {} };
  }

  const scope = root || document;
  const widgets = scope.querySelectorAll('[data-workspace-search]');
  const controllers = [];
  const resolveFetch = () => fetchImpl || globalThis.fetch;

  for (const widget of widgets) {
    if (widget.dataset.initialized === 'true') continue;
    const trigger = widget.querySelector('[data-search-trigger]');
    const popup = widget.querySelector('[data-search-popup]');
    const input = widget.querySelector('[data-search-input]');
    const statusEl = widget.querySelector('[data-search-status]');
    const resultsEl = widget.querySelector('[data-search-results]');
    if (!trigger || !popup || !input || !statusEl || !resultsEl) continue;

    widget.dataset.initialized = 'true';

    let isOpen = false;
    let debounceTimer = null;
    let activeAbort = null;
    let requestToken = 0;
    let highlightedIndex = -1;
    let optionNodes = [];
    const listeners = [];

    function resolveSearchScope() {
      const contentEl = scope.querySelector?.('.ws-content');
      const rawView = widget.dataset?.wsView || contentEl?.dataset?.wsView || 'all';
      const activeFolderId = widget.dataset?.wsActiveFolderId || contentEl?.dataset?.wsActiveFolderId || '';
      const activeFolderName = widget.dataset?.wsActiveFolderName || '';
      const activeProduct = widget.dataset?.wsProduct || contentEl?.dataset?.wsProduct || '';
      const viewScope = rawView === 'trash'
        ? 'trash'
        : rawView === 'recent'
          ? 'recent'
          : (rawView === 'folder' || activeFolderId)
            ? 'folder'
            : 'all';
      return { viewScope, activeFolderId, activeFolderName, activeProduct };
    }

    function on(target, type, handler, opts) {
      target.addEventListener(type, handler, opts);
      listeners.push(() => target.removeEventListener(type, handler, opts));
    }

    function cancelPending() {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      if (activeAbort && typeof activeAbort.abort === 'function') {
        activeAbort.abort();
      }
      activeAbort = null;
    }

    function setStatus(message, state = 'idle') {
      statusEl.textContent = message;
      statusEl.dataset.state = state;
      statusEl.hidden = !message;
    }

    function clearResults() {
      optionNodes = [];
      highlightedIndex = -1;
      input.removeAttribute('aria-activedescendant');
      if (typeof resultsEl.replaceChildren === 'function') {
        resultsEl.replaceChildren();
      } else {
        while (resultsEl.firstChild) {
          resultsEl.removeChild(resultsEl.firstChild);
        }
      }
    }

    function setHighlighted(index, { scroll = true } = {}) {
      if (optionNodes.length === 0) {
        highlightedIndex = -1;
        input.removeAttribute('aria-activedescendant');
        return;
      }
      const next = Math.max(0, Math.min(optionNodes.length - 1, index));
      highlightedIndex = next;
      for (let i = 0; i < optionNodes.length; i += 1) {
        const active = i === next;
        optionNodes[i].classList.toggle('is-highlighted', active);
        optionNodes[i].setAttribute('aria-selected', String(active));
      }
      const activeNode = optionNodes[next];
      if (activeNode) {
        if (activeNode.id) {
          input.setAttribute('aria-activedescendant', activeNode.id);
        }
        if (scroll && typeof activeNode.scrollIntoView === 'function') {
          activeNode.scrollIntoView({ block: 'nearest' });
        }
      }
    }

    function resolveProjectHref(project, viewScope) {
      const isTrashed = Boolean(project.isTrashed) || viewScope === 'trash';
      if (isTrashed) {
        if (project.workspaceHref) return project.workspaceHref;
        if (project.folderId && project.folderIsTrashed) {
          return `/files/trash/folder/${encodeURIComponent(String(project.folderId).replace(/^fld_/, ''))}`;
        }
        return '/files/trash';
      }
      const fallbackId = String(project.id || '');
      const fallbackUuid = fallbackId.replace(/^(?:doc_|design_)/, '');
      return project.editorUrl || `/files/frame/${encodeURIComponent(fallbackUuid)}`;
    }

    function resolveFolderHref(folder, viewScope) {
      const isTrashed = Boolean(folder.isTrashed) || viewScope === 'trash';
      if (isTrashed) {
        return `/files/trash/folder/${encodeURIComponent(String(folder.id || '').replace(/^fld_/, ''))}`;
      }
      if (folder.canonicalUrl) return folder.canonicalUrl;
      if (folder.url) return folder.url;
      const uuid = String(folder.id || '').replace(/^fld_/, '');
      return `/files/folder/${encodeURIComponent(uuid)}`;
    }

    function renderResults(payload, query, { viewScope, activeFolderName }) {
      clearResults();
      const projects = Array.isArray(payload?.projects) ? payload.projects : [];
      const folders = Array.isArray(payload?.folders) ? payload.folders : [];
      const total = folders.length + projects.length;
      const trimmed = query.trim();

      if (total === 0) {
        let emptyMessage;
        if (trimmed) {
          if (viewScope === 'trash') {
            emptyMessage = `No trashed items match "${trimmed}".`;
          } else if (viewScope === 'folder') {
            emptyMessage = `No items in ${activeFolderName || 'this folder'} match "${trimmed}".`;
          } else {
            emptyMessage = `No projects match "${trimmed}".`;
          }
        } else if (viewScope === 'trash') {
          emptyMessage = 'Trash is empty.';
        } else if (viewScope === 'folder') {
          emptyMessage = `No projects in ${activeFolderName || 'this folder'} yet.`;
        } else {
          emptyMessage = 'No projects in your workspace yet.';
        }
        setStatus(emptyMessage, 'empty');
        return;
      }

      let readyMessage;
      if (trimmed) {
        readyMessage = `${total} result${total === 1 ? '' : 's'}`;
      } else if (viewScope === 'trash') {
        readyMessage = 'Trashed items';
      } else if (viewScope === 'folder') {
        readyMessage = activeFolderName ? `In ${activeFolderName}` : 'Folder items';
      } else {
        readyMessage = 'Recent projects';
      }
      setStatus(readyMessage, 'ready');

      let optionIndex = 0;

      for (const folder of folders) {
        const link = document.createElement('a');
        link.id = `ws-search-opt-${optionIndex}`;
        optionIndex += 1;
        link.className = 'ws-search-result-item';
        link.dataset.resultType = 'folder';
        link.setAttribute('role', 'option');
        link.setAttribute('aria-selected', 'false');
        link.href = resolveFolderHref(folder, viewScope);

        link.appendChild(createFolderIconSvg());

        const body = document.createElement('span');
        body.className = 'ws-search-result-body';

        const titleSpan = document.createElement('span');
        titleSpan.className = 'ws-search-result-title';
        titleSpan.textContent = folder.name || 'Untitled folder';
        body.appendChild(titleSpan);

        const metaSpan = document.createElement('span');
        metaSpan.className = 'ws-search-result-meta';
        const isTrashed = Boolean(folder.isTrashed) || viewScope === 'trash';
        const parentPart = folder.parentName ? ` · in ${folder.parentName}` : '';
        metaSpan.textContent = isTrashed
          ? `Folder in Trash${parentPart}`
          : `Folder${parentPart}`;
        body.appendChild(metaSpan);

        link.appendChild(body);
        resultsEl.appendChild(link);
        optionNodes.push(link);
      }

      for (const project of projects) {
        const link = document.createElement('a');
        link.id = `ws-search-opt-${optionIndex}`;
        optionIndex += 1;
        link.className = 'ws-search-result-item';
        link.dataset.resultType = 'project';
        link.setAttribute('role', 'option');
        link.setAttribute('aria-selected', 'false');
        link.href = resolveProjectHref(project, viewScope);

        const logoUrl = project.productLogoUrl || '/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png';
        const iconImg = document.createElement('img');
        iconImg.className = 'ws-search-result-emblem';
        iconImg.src = logoUrl;
        iconImg.alt = '';
        iconImg.width = 16;
        iconImg.height = 16;
        iconImg.setAttribute('aria-hidden', 'true');
        link.appendChild(iconImg);

        const body = document.createElement('span');
        body.className = 'ws-search-result-body';

        const titleSpan = document.createElement('span');
        titleSpan.className = 'ws-search-result-title';
        titleSpan.textContent = project.title || 'Untitled';
        body.appendChild(titleSpan);

        const metaSpan = document.createElement('span');
        metaSpan.className = 'ws-search-result-meta';
        const isTrashed = Boolean(project.isTrashed) || viewScope === 'trash';
        const productLabel = project.productName || 'HF Frame';
        if (isTrashed) {
          const folderPart = project.folderName ? ` · in ${project.folderName}` : '';
          const activePart = project.activePageName ? ` · Active: ${project.activePageName}` : '';
          metaSpan.textContent = `${productLabel} · In Trash${folderPart}${activePart}`;
        } else {
          const activeLabel = project.activePageName ? `Active: ${project.activePageName}` : 'Active: —';
          const folderLabel = project.folderName ? ` · ${project.folderName}` : '';
          metaSpan.textContent = `${productLabel} · ${activeLabel}${folderLabel}`;
        }
        body.appendChild(metaSpan);

        link.appendChild(body);
        resultsEl.appendChild(link);
        optionNodes.push(link);
      }
    }

    async function runSearch(query) {
      const doFetch = resolveFetch();
      if (typeof doFetch !== 'function') {
        setStatus('Search is unavailable right now.', 'error');
        return;
      }

      if (activeAbort && typeof activeAbort.abort === 'function') {
        activeAbort.abort();
      }
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      activeAbort = controller;
      const token = ++requestToken;

      const scopeInfo = resolveSearchScope();
      const { viewScope, activeFolderId, activeProduct } = scopeInfo;

      setStatus(
        query.trim()
          ? 'Searching...'
          : viewScope === 'trash'
            ? 'Loading trashed items...'
            : 'Loading recent projects...',
        'loading',
      );

      const params = new URLSearchParams({
        view: viewScope,
        limit: String(SEARCH_LIMIT),
      });
      if (activeFolderId && (viewScope === 'folder' || viewScope === 'trash')) {
        params.set('folderId', activeFolderId);
      }
      if (activeProduct && activeProduct === 'frame' && viewScope !== 'trash') {
        params.set('product', activeProduct);
      }
      if (query.trim()) {
        params.set('q', query.trim());
      }

      try {
        const res = await doFetch(`/api/projects?${params.toString()}`, {
          method: 'GET',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          signal: controller ? controller.signal : undefined,
        });
        if (token !== requestToken || !isOpen) return;
        if (!res || !res.ok) {
          throw new Error('Search request failed');
        }
        const payload = await res.json();
        if (token !== requestToken || !isOpen) return;
        renderResults(payload, query, scopeInfo);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        if (token !== requestToken || !isOpen) return;
        clearResults();
        setStatus('Could not load search results. Please try again.', 'error');
      } finally {
        if (activeAbort === controller) {
          activeAbort = null;
        }
      }
    }

    function scheduleSearch(query, { immediate = false } = {}) {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      if (immediate) {
        runSearch(query);
        return;
      }
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        runSearch(query);
      }, debounceMs);
    }

    function reposition() {
      if (!isOpen) return;
      positionFloatingOverlay(trigger, popup, {
        align: 'start',
        gap: 6,
        margin: 8,
        minWidth: 280,
        maxAllowedHeight: 380,
      });
    }

    function close({ restoreFocus = false } = {}) {
      if (!isOpen) return;
      isOpen = false;
      cancelPending();
      popup.hidden = true;
      popup.style.left = '';
      popup.style.top = '';
      popup.style.maxHeight = '';
      delete popup.dataset.placement;
      trigger.setAttribute('aria-expanded', 'false');
      if (restoreFocus && typeof trigger.focus === 'function') {
        trigger.focus();
      }
    }

    function open() {
      if (isOpen) {
        input.focus();
        return;
      }
      closeActiveDropdownOverlay({ restoreFocus: false });
      dispatchCloseOthers('workspace-search');

      isOpen = true;
      popup.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      reposition();

      if (typeof input.focus === 'function') {
        input.focus();
      }
      scheduleSearch(input.value || '', { immediate: true });
    }

    on(trigger, 'click', (event) => {
      event.stopPropagation();
      if (isOpen) {
        close({ restoreFocus: false });
      } else {
        open();
      }
    });

    on(trigger, 'keydown', (event) => {
      if ((event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') && !isOpen) {
        event.preventDefault();
        open();
      } else if (event.key === 'Escape' && isOpen) {
        event.preventDefault();
        event.stopPropagation();
        close({ restoreFocus: true });
      }
    });

    on(input, 'input', () => {
      if (!isOpen) return;
      highlightedIndex = -1;
      input.removeAttribute('aria-activedescendant');
      scheduleSearch(input.value || '', { immediate: false });
    });

    on(input, 'keydown', (event) => {
      if (event.key === 'ArrowDown') {
        if (optionNodes.length > 0) {
          event.preventDefault();
          const next = highlightedIndex < 0 ? 0 : (highlightedIndex + 1) % optionNodes.length;
          setHighlighted(next);
        }
      } else if (event.key === 'ArrowUp') {
        if (optionNodes.length > 0) {
          event.preventDefault();
          const next = highlightedIndex <= 0 ? optionNodes.length - 1 : highlightedIndex - 1;
          setHighlighted(next);
        }
      } else if (event.key === 'Enter') {
        if (highlightedIndex >= 0 && optionNodes[highlightedIndex]) {
          event.preventDefault();
          const target = optionNodes[highlightedIndex];
          close({ restoreFocus: false });
          if (typeof target.click === 'function') {
            target.click();
          } else if (target.href && typeof window.location !== 'undefined') {
            window.location.href = target.href;
          }
        }
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close({ restoreFocus: true });
      }
    });

    on(popup, 'pointerdown', (event) => {
      event.stopPropagation();
    });

    on(popup, 'click', (event) => {
      const link = event.target.closest?.('a.ws-search-result-item');
      if (link) {
        close({ restoreFocus: false });
      }
    });

    on(popup, 'mousemove', (event) => {
      const item = event.target.closest?.('.ws-search-result-item');
      if (!item) return;
      const idx = optionNodes.indexOf(item);
      if (idx >= 0 && idx !== highlightedIndex) {
        setHighlighted(idx, { scroll: false });
      }
    });

    on(document, 'pointerdown', (event) => {
      if (!isOpen) return;
      const target = event.target;
      if (target && (widget.contains(target) || popup.contains(target))) {
        return;
      }
      close({ restoreFocus: false });
    }, true);

    on(document, 'hf-fig:overlay-close-all', (event) => {
      if (event.detail?.source === 'workspace-search') return;
      close({ restoreFocus: false });
    });

    on(window, 'resize', () => {
      reposition();
    });

    on(window, 'scroll', () => {
      reposition();
    }, true);

    controllers.push({
      open,
      close,
      destroy() {
        close({ restoreFocus: false });
        for (const off of listeners) off();
        delete widget.dataset.initialized;
      },
    });
  }

  return {
    open() {
      controllers[0]?.open();
    },
    close(opts) {
      for (const ctrl of controllers) ctrl.close(opts);
    },
    destroy() {
      for (const ctrl of controllers) ctrl.destroy();
    },
  };
}
