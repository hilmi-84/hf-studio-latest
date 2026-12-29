const STORAGE_KEY_PREFIX = 'hf-fig:sidebar-expanded-folders:';

export function buildSidebarStorageKey(userId) {
  const safeUser = String(userId || 'anonymous').trim() || 'anonymous';
  return `${STORAGE_KEY_PREFIX}${safeUser}`;
}

function readExpandedSet(userId, storage = null) {
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store || typeof store.getItem !== 'function') {
    return new Set();
  }
  try {
    const raw = store.getItem(buildSidebarStorageKey(userId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item) => typeof item === 'string' && item.trim().length > 0));
  } catch {
    return new Set();
  }
}

function writeExpandedSet(userId, expandedSet, storage = null) {
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store || typeof store.setItem !== 'function') {
    return;
  }
  try {
    store.setItem(buildSidebarStorageKey(userId), JSON.stringify(Array.from(expandedSet)));
  } catch {
    // Storage quota or privacy mode errors are non-fatal for sidebar navigation
  }
}

function collectAncestorIdsFromItem(treeEl, targetItemEl) {
  const ancestors = [];
  let cursor = targetItemEl?.parentElement?.closest?.('[data-tree-item]') || null;
  while (cursor && treeEl.contains(cursor)) {
    const id = cursor.dataset?.folderId;
    if (id) ancestors.push(id);
    cursor = cursor.parentElement?.closest?.('[data-tree-item]') || null;
  }
  return ancestors;
}

function setNodeExpanded(itemEl, expanded) {
  if (!itemEl) return;
  const toggleBtn = itemEl.querySelector(':scope > .ws-tree-row > [data-tree-toggle]');
  const childList = itemEl.querySelector(':scope > [data-tree-children]');
  if (!toggleBtn || !childList) return;

  const isOpen = Boolean(expanded);
  itemEl.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  toggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  childList.hidden = !isOpen;
}

function getVisibleTreeFocusTargets(treeEl) {
  return Array.from(treeEl.querySelectorAll('[data-tree-item]'))
    .filter((item) => {
      let ancestor = item.parentElement?.closest?.('[data-tree-children]');
      while (ancestor && treeEl.contains(ancestor)) {
        if (ancestor.hidden) return false;
        ancestor = ancestor.parentElement?.closest?.('[data-tree-children]');
      }
      return true;
    })
    .map((item) => item.querySelector(':scope > .ws-tree-row > .ws-tree-link'))
    .filter(Boolean);
}

export function initFolderTree({ root = null, storage = null } = {}) {
  const scope = root || (typeof document !== 'undefined' ? document : null);
  if (!scope) return { destroy: () => {} };

  const trees = Array.from(scope.querySelectorAll('[data-folder-tree]'));
  const cleanups = [];

  for (const treeEl of trees) {
    if (treeEl.dataset.folderTreeReady === '1') continue;
    treeEl.dataset.folderTreeReady = '1';

    const userId = treeEl.dataset.userId || 'anonymous';
    const expanded = readExpandedSet(userId, storage);

    // Ensure the active folder's ancestor chain is revealed without mutating any DB state
    const activeLink = treeEl.querySelector('.ws-tree-link.is-active');
    const activeItem = activeLink?.closest?.('[data-tree-item]') || null;
    if (activeItem) {
      for (const ancestorId of collectAncestorIdsFromItem(treeEl, activeItem)) {
        expanded.add(ancestorId);
      }
    }

    const items = Array.from(treeEl.querySelectorAll('[data-tree-item]'));
    for (const itemEl of items) {
      const folderId = itemEl.dataset.folderId || '';
      const hasChildren = itemEl.dataset.hasChildren === '1';
      if (!hasChildren) continue;
      setNodeExpanded(itemEl, expanded.has(folderId));
    }

    const handleClick = (event) => {
      const toggleBtn = event.target?.closest?.('[data-tree-toggle]');
      if (!toggleBtn || !treeEl.contains(toggleBtn)) return;

      event.preventDefault();
      event.stopPropagation();

      const itemEl = toggleBtn.closest('[data-tree-item]');
      const folderId = itemEl?.dataset?.folderId || '';
      if (!itemEl || !folderId || itemEl.dataset.hasChildren !== '1') return;

      const nextExpanded = itemEl.getAttribute('aria-expanded') !== 'true';
      setNodeExpanded(itemEl, nextExpanded);
      if (nextExpanded) {
        expanded.add(folderId);
      } else {
        expanded.delete(folderId);
      }
      writeExpandedSet(userId, expanded, storage);
    };

    const handleKeyDown = (event) => {
      const activeEl = event.target;
      if (!activeEl || !treeEl.contains(activeEl)) return;
      const itemEl = activeEl.closest?.('[data-tree-item]');
      if (!itemEl || !treeEl.contains(itemEl)) return;
      const folderId = itemEl.dataset.folderId || '';
      const hasChildren = itemEl.dataset.hasChildren === '1';
      const isExpanded = itemEl.getAttribute('aria-expanded') === 'true';

      if (event.key === 'ArrowRight') {
        if (hasChildren && !isExpanded) {
          event.preventDefault();
          setNodeExpanded(itemEl, true);
          expanded.add(folderId);
          writeExpandedSet(userId, expanded, storage);
        } else if (hasChildren && isExpanded) {
          event.preventDefault();
          const firstChildLink = itemEl.querySelector(':scope > [data-tree-children] > [data-tree-item] > .ws-tree-row > .ws-tree-link');
          firstChildLink?.focus?.();
        }
        return;
      }

      if (event.key === 'ArrowLeft') {
        if (hasChildren && isExpanded) {
          event.preventDefault();
          setNodeExpanded(itemEl, false);
          expanded.delete(folderId);
          writeExpandedSet(userId, expanded, storage);
        } else {
          const parentItem = itemEl.parentElement?.closest?.('[data-tree-item]');
          const parentLink = parentItem?.querySelector?.(':scope > .ws-tree-row > .ws-tree-link');
          if (parentLink && treeEl.contains(parentLink)) {
            event.preventDefault();
            parentLink.focus?.();
          }
        }
        return;
      }

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const links = getVisibleTreeFocusTargets(treeEl);
        const currentLink = itemEl.querySelector(':scope > .ws-tree-row > .ws-tree-link');
        const idx = links.indexOf(currentLink);
        if (idx === -1 || links.length === 0) return;
        event.preventDefault();
        const nextIdx = event.key === 'ArrowDown'
          ? Math.min(links.length - 1, idx + 1)
          : Math.max(0, idx - 1);
        links[nextIdx]?.focus?.();
      }
    };

    treeEl.addEventListener('click', handleClick);
    treeEl.addEventListener('keydown', handleKeyDown);
    cleanups.push(() => {
      treeEl.removeEventListener('click', handleClick);
      treeEl.removeEventListener('keydown', handleKeyDown);
      delete treeEl.dataset.folderTreeReady;
    });
  }

  return {
    destroy() {
      for (const cleanup of cleanups) cleanup();
    },
  };
}
