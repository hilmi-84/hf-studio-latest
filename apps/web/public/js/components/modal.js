export function initModal({ bus } = {}) {
  const backdropEl = document.querySelector('[data-component="modal"]');
  if (!backdropEl || backdropEl.dataset.initialized === 'true') return null;
  backdropEl.dataset.initialized = 'true';

  const titleEl = backdropEl.querySelector('[data-modal-title]');
  const bodyEl = backdropEl.querySelector('[data-modal-body]');
  const closeTriggers = backdropEl.querySelectorAll('[data-modal-close]');
  const cancelBtn = backdropEl.querySelector('[data-modal-cancel]');
  const confirmBtn = backdropEl.querySelector('[data-modal-confirm]');
  const footerCloseBtn = backdropEl.querySelector('.hf-fig-modal-footer [data-modal-close]');

  let lastFocusedEl = null;
  let activeConfirmCallbacks = null;

  function hideBackdrop() {
    if (backdropEl.hidden) return;
    backdropEl.hidden = true;
    if (lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
      lastFocusedEl.focus();
      lastFocusedEl = null;
    }
  }

  function closeModal({ invokeCancel = true } = {}) {
    const callbacks = activeConfirmCallbacks;
    activeConfirmCallbacks = null;
    hideBackdrop();
    if (invokeCancel && typeof callbacks?.onCancel === 'function') {
      callbacks.onCancel();
    }
  }

  function openModal({ title = 'Info', message = '' } = {}) {
    activeConfirmCallbacks = null;
    lastFocusedEl = document.activeElement;
    if (titleEl) titleEl.textContent = title;
    if (bodyEl) bodyEl.textContent = message;
    if (cancelBtn) cancelBtn.hidden = true;
    if (confirmBtn) confirmBtn.hidden = true;
    if (footerCloseBtn) footerCloseBtn.hidden = false;
    backdropEl.hidden = false;
    const firstClose = footerCloseBtn || closeTriggers[0] || null;
    if (firstClose) firstClose.focus();
  }

  function openConfirm({
    title = 'Confirm action',
    message = '',
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    tone = 'danger',
    onConfirm = null,
    onCancel = null,
  } = {}) {
    activeConfirmCallbacks = { onConfirm, onCancel };
    lastFocusedEl = document.activeElement;
    if (titleEl) titleEl.textContent = title;
    if (bodyEl) bodyEl.textContent = message;
    if (cancelBtn) {
      cancelBtn.textContent = cancelLabel;
      cancelBtn.hidden = false;
    }
    if (confirmBtn) {
      confirmBtn.textContent = confirmLabel;
      confirmBtn.classList?.toggle('hf-fig-btn--danger', tone === 'danger');
      confirmBtn.classList?.toggle('hf-fig-btn--primary', tone !== 'danger');
      confirmBtn.hidden = false;
    }
    if (footerCloseBtn) footerCloseBtn.hidden = true;
    backdropEl.hidden = false;
    if (confirmBtn) confirmBtn.focus();
    else if (cancelBtn) cancelBtn.focus();
  }

  for (const btn of closeTriggers) {
    btn.addEventListener('click', () => closeModal({ invokeCancel: true }));
  }

  cancelBtn?.addEventListener('click', () => closeModal({ invokeCancel: true }));

  confirmBtn?.addEventListener('click', () => {
    const callbacks = activeConfirmCallbacks;
    activeConfirmCallbacks = null;
    hideBackdrop();
    if (typeof callbacks?.onConfirm === 'function') {
      callbacks.onConfirm();
    }
  });

  backdropEl.addEventListener('click', (event) => {
    if (event.target === backdropEl) {
      closeModal({ invokeCancel: true });
    }
  });

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', (event) => {
      if (!backdropEl.hidden && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeModal({ invokeCancel: true });
      }
    });
  }

  if (bus) {
    bus.on('modal:open', openModal);
    bus.on('modal:confirm', openConfirm);
    bus.on('overlay:close-all', () => closeModal({ invokeCancel: true }));
  }

  return { openModal, openConfirm, closeModal };
}
