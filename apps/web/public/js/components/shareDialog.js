import { openUrlInNewTab } from '../core/shareUrls.js';

function readProjectMeta() {
  const el = document.getElementById('hf-frame-project-meta');
  if (!el?.textContent) return null;
  try {
    return JSON.parse(el.textContent);
  } catch {
    return null;
  }
}

function readCsrfToken() {
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
}

function toAbsoluteUrl(relativePath) {
  if (!relativePath) return '';
  try {
    return new URL(relativePath, window.location.origin).toString();
  } catch {
    return relativePath;
  }
}

function extractInitials(name = 'Owner') {
  const parts = String(name || 'Owner').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'O';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

async function copyText(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.className = 'sr-only';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(ta);
  return ok;
}

const VISIBILITY_META = Object.freeze({
  private: {
    label: 'Private',
    icon: '#ico-lock',
  },
  link: {
    label: 'Anyone with the link',
    icon: '#ico-globe',
  },
});

const ACCESS_META = Object.freeze({
  view: {
    label: 'Can view',
  },
  edit: {
    label: 'Can edit',
  },
});

export function initShareDialog({ state, bus }) {
  const backdropEl = document.querySelector('[data-component="share-dialog"]');
  const titleEl = document.querySelector('[data-share-title]');
  const urlInputEl = document.querySelector('[data-share-field="shareUrl"]');
  const urlHintEl = document.querySelector('[data-share-url-hint]');
  const openActiveBtn = document.querySelector('[data-action="share-open-active"]');
  const copyBtn = document.querySelector('[data-action="share-copy-link"]');
  const copyIconUse = document.querySelector('[data-share-copy-icon] use');
  const copyLabelEl = document.querySelector('[data-share-copy-label]');
  const visIconWrapEl = document.querySelector('[data-share-visibility-icon-wrap]');
  const visIconUse = document.querySelector('[data-share-visibility-icon] use');
  const accessGroupEl = document.querySelector('[data-share-access-group]');
  const accessHelpEl = document.querySelector('[data-share-access-help]');
  const ownerInitialsEl = document.querySelector('[data-share-owner-initials]');
  const ownerNameEl = document.querySelector('[data-share-owner-name]');
  const ownerSubEl = document.querySelector('[data-share-owner-sub]');
  const statusEl = document.querySelector('[data-share-status]');
  const closeBtns = document.querySelectorAll('[data-action="share-close"]');
  const demoNoticeEl = document.querySelector('[data-share-demo-notice]');
  const demoExportBtn = document.querySelector('[data-action="share-export-demo-package"]');
  const serverOnlyEls = backdropEl ? backdropEl.querySelectorAll('[data-share-server-section], .share-divider, .share-access-section, .share-people-section, .share-account-note') : [];

  if (!backdropEl) return null;

  const ddMap = {};
  for (const name of ['visibility', 'accessLevel']) {
    const root = backdropEl.querySelector(`[data-share-dd="${name}"]`);
    const trigger = backdropEl.querySelector(`[data-share-dd-trigger="${name}"]`);
    const menu = backdropEl.querySelector(`[data-share-dd-menu="${name}"]`);
    const label = backdropEl.querySelector(`[data-share-dd-label="${name}"]`);
    const options = Array.from(backdropEl.querySelectorAll(`[data-share-dd-option="${name}"]`));
    ddMap[name] = { name, root, trigger, menu, label, options };
  }

  let currentShare = null;
  let openDropdownName = null;
  let saving = false;
  let statusTimer = null;
  let copyResetTimer = null;

  function setStatus(message, isError = false) {
    if (!statusEl) return;
    if (statusTimer) {
      clearTimeout(statusTimer);
      statusTimer = null;
    }
    statusEl.textContent = message;
    statusEl.classList.toggle('is-error', isError);
    statusEl.hidden = !message;
    if (message && !isError) {
      statusTimer = setTimeout(() => {
        statusEl.hidden = true;
      }, 2800);
    }
  }

  function closeAllDropdowns() {
    for (const dd of Object.values(ddMap)) {
      if (dd.menu) dd.menu.hidden = true;
      if (dd.trigger) dd.trigger.setAttribute('aria-expanded', 'false');
      if (dd.root) dd.root.classList.remove('is-open');
    }
    openDropdownName = null;
  }

  function openDropdown(name) {
    if (saving) return;
    const dd = ddMap[name];
    if (!dd || !dd.menu || !dd.trigger) return;
    const wasOpen = openDropdownName === name;
    closeAllDropdowns();
    if (wasOpen) return;

    dd.menu.hidden = false;
    dd.trigger.setAttribute('aria-expanded', 'true');
    dd.root?.classList.add('is-open');
    openDropdownName = name;

    const selected = dd.options.find((opt) => opt.getAttribute('aria-selected') === 'true') || dd.options[0];
    selected?.focus?.();
  }

  function setDropdownDisabled(disabled) {
    for (const dd of Object.values(ddMap)) {
      if (dd.trigger) dd.trigger.disabled = Boolean(disabled);
    }
  }

  function syncDropdownVisual(name, value) {
    const dd = ddMap[name];
    if (!dd) return;
    for (const opt of dd.options) {
      const selected = opt.dataset.value === value;
      opt.classList.toggle('is-selected', selected);
      opt.setAttribute('aria-selected', String(selected));
    }
    if (name === 'visibility') {
      const info = VISIBILITY_META[value] || VISIBILITY_META.private;
      if (dd.label) dd.label.textContent = info.label;
    } else if (name === 'accessLevel') {
      const info = ACCESS_META[value] || ACCESS_META.view;
      if (dd.label) dd.label.textContent = info.label;
    }
  }

  function getActiveRelativeUrl() {
    const meta = readProjectMeta();
    const urlId = currentShare?.urlId || meta?.urlId || '';
    return currentShare?.shareFrameUrl
      || meta?.shareFrameUrl
      || (urlId ? `/share/frame/${encodeURIComponent(urlId)}` : '')
      || currentShare?.shareUrl
      || '';
  }

  function renderActiveLink() {
    const rel = getActiveRelativeUrl();
    if (urlInputEl) {
      urlInputEl.value = toAbsoluteUrl(rel);
    }
    if (urlHintEl) {
      urlHintEl.textContent = 'Includes both Frame view and interactive Prototype Player.';
    }
  }

  function renderOwnerInfo() {
    const meta = readProjectMeta();
    if (titleEl) {
      const docTitle = meta?.title || 'document';
      titleEl.textContent = `Share "${docTitle}"`;
    }
    const ownerName = meta?.ownerName || 'You';
    const ownerUsername = meta?.ownerUsername || '';
    if (ownerInitialsEl) ownerInitialsEl.textContent = extractInitials(ownerName);
    if (ownerNameEl) ownerNameEl.textContent = `${ownerName} (you)`;
    if (ownerSubEl) {
      ownerSubEl.textContent = ownerUsername ? `@${ownerUsername} · Document owner` : 'Document owner';
    }
  }

  function renderShare(share) {
    currentShare = share;
    const visibility = share?.visibility === 'link' ? 'link' : 'private';
    const accessLevel = share?.accessLevel === 'edit' ? 'edit' : 'view';
    const isLink = visibility === 'link';
    const isEdit = accessLevel === 'edit';

    syncDropdownVisual('visibility', visibility);
    syncDropdownVisual('accessLevel', accessLevel);

    if (visIconWrapEl) visIconWrapEl.classList.toggle('is-public', isLink);
    if (visIconUse) visIconUse.setAttribute('href', isLink ? '#ico-globe' : '#ico-lock');

    if (accessGroupEl) accessGroupEl.hidden = !isLink;
    if (accessHelpEl) {
      accessHelpEl.hidden = !isLink;
      accessHelpEl.textContent = isEdit
        ? 'Guests can view in read-only mode. Editing requires signing in with an existing HF Studio account.'
        : 'Anyone with this link can inspect the design and run prototypes without signing in.';
    }

    renderActiveLink();
  }

  async function fetchCurrentShare() {
    const meta = readProjectMeta();
    const key = meta?.id || meta?.slug;
    if (!key) return;
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(key)}/share`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.error || 'Could not load sharing settings.');
      }
      renderShare(payload.share);
    } catch (err) {
      setStatus(err?.message || 'Unable to load sharing settings.', true);
    }
  }

  async function persistShareChange(patch) {
    const meta = readProjectMeta();
    const key = meta?.id || meta?.slug;
    if (!key || saving) return;

    const nextVisibility = patch.visibility ?? currentShare?.visibility ?? 'private';
    const nextAccessLevel = patch.accessLevel ?? currentShare?.accessLevel ?? 'view';

    saving = true;
    closeAllDropdowns();
    setDropdownDisabled(true);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(key)}/share`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': readCsrfToken(),
        },
        body: JSON.stringify({
          visibility: nextVisibility,
          accessLevel: nextAccessLevel,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.error || 'Could not update sharing settings.');
      }
      renderShare(payload.share);
      setStatus('Access settings updated.');
    } catch (err) {
      setStatus(err?.message || 'Failed to save sharing settings.', true);
      if (currentShare) renderShare(currentShare);
    } finally {
      saving = false;
      setDropdownDisabled(false);
    }
  }

  function open() {
    const meta = readProjectMeta();
    if (meta?.isSharedEditor) {
      bus.emit('toast:show', { message: 'Only the document owner can manage sharing settings.' });
      return;
    }
    closeAllDropdowns();
    renderOwnerInfo();
    const isDemo = Boolean(state?.workspaceBackend?.isDemoMode?.() || meta?.isDemo || meta?.storageMode === 'demo');
    if (demoNoticeEl) demoNoticeEl.hidden = !isDemo;
    for (const el of serverOnlyEls) {
      el.hidden = isDemo;
    }
    backdropEl.hidden = false;
    backdropEl.setAttribute('aria-hidden', 'false');
    if (state) state.shareDialogOpen = true;
    if (isDemo) {
      setStatus('');
      return;
    }
    if (meta?.share) {
      renderShare(meta.share);
    } else {
      renderActiveLink();
    }
    void fetchCurrentShare();
  }

  function close() {
    closeAllDropdowns();
    backdropEl.hidden = true;
    backdropEl.setAttribute('aria-hidden', 'true');
    if (state) state.shareDialogOpen = false;
  }

  async function handleCopy() {
    const rel = getActiveRelativeUrl();
    const abs = toAbsoluteUrl(rel || urlInputEl?.value || '');
    if (!abs) return;
    try {
      await copyText(abs);
      setStatus('Share link copied.');
      if (copyLabelEl) copyLabelEl.textContent = 'Copied';
      if (copyIconUse) copyIconUse.setAttribute('href', '#ico-check');
      copyBtn?.classList.add('is-copied');
      if (copyResetTimer) clearTimeout(copyResetTimer);
      copyResetTimer = setTimeout(() => {
        if (copyLabelEl) copyLabelEl.textContent = 'Copy link';
        if (copyIconUse) copyIconUse.setAttribute('href', '#ico-copy');
        copyBtn?.classList.remove('is-copied');
      }, 1800);
    } catch {
      setStatus('Select and copy the URL manually.', true);
    }
  }

  // Bind custom dropdowns
  for (const dd of Object.values(ddMap)) {
    dd.trigger?.addEventListener('click', (event) => {
      event.stopPropagation();
      openDropdown(dd.name);
    });

    dd.trigger?.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openDropdown(dd.name);
      }
    });

    dd.options.forEach((opt, idx) => {
      opt.addEventListener('click', (event) => {
        event.stopPropagation();
        const nextVal = opt.dataset.value;
        if (!nextVal) return;
        closeAllDropdowns();
        dd.trigger?.focus?.();
        if (dd.name === 'visibility') {
          if (nextVal !== currentShare?.visibility) {
            void persistShareChange({ visibility: nextVal });
          }
        } else if (dd.name === 'accessLevel') {
          if (nextVal !== currentShare?.accessLevel) {
            void persistShareChange({ accessLevel: nextVal });
          }
        }
      });

      opt.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          const next = dd.options[(idx + 1) % dd.options.length];
          next?.focus?.();
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          const prev = dd.options[(idx - 1 + dd.options.length) % dd.options.length];
          prev?.focus?.();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          closeAllDropdowns();
          dd.trigger?.focus?.();
        } else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          opt.click();
        }
      });
    });
  }

  urlInputEl?.addEventListener('click', () => {
    urlInputEl.select();
  });

  openActiveBtn?.addEventListener('click', () => {
    const abs = toAbsoluteUrl(getActiveRelativeUrl());
    if (abs) openUrlInNewTab(abs);
  });

  copyBtn?.addEventListener('click', () => {
    void handleCopy();
  });

  for (const btn of closeBtns) {
    btn.addEventListener('click', close);
  }

  demoExportBtn?.addEventListener('click', async () => {
    try {
      const res = await state?.workspaceBackend?.exportActiveDemoPackage?.();
      if (res?.fileName) {
        setStatus(`Exported "${res.fileName}".`);
      }
    } catch (err) {
      setStatus(err?.message || 'Could not export Demo package.', true);
    }
  });

  backdropEl.addEventListener('click', (event) => {
    if (openDropdownName && !event.target.closest?.('[data-share-dd]')) {
      closeAllDropdowns();
      return;
    }
    if (event.target === backdropEl) close();
  });

  document.addEventListener('keydown', (event) => {
    if (backdropEl.hidden) return;
    if (event.key === 'Escape') {
      if (openDropdownName) {
        event.preventDefault();
        const prev = ddMap[openDropdownName];
        closeAllDropdowns();
        prev?.trigger?.focus?.();
      } else {
        close();
      }
    }
  });

  bus.on('share:open', open);
  bus.on('share:close', close);

  return { open, close };
}
