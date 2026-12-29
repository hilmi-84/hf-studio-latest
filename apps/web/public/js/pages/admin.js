function initOneTimePasswordCopy() {
  const buttons = document.querySelectorAll('[data-copy-trigger]');
  for (const btn of buttons) {
    btn.addEventListener('click', async () => {
      const box = btn.closest('[data-one-time-password-box]');
      const valueEl = box?.querySelector('[data-copy-value]');
      if (!valueEl) return;
      try {
        await navigator.clipboard.writeText(valueEl.textContent.trim());
        btn.textContent = 'Copied';
      } catch {
        btn.textContent = 'Select & Copy';
      }
    });
  }
}

function initSafeDeleteConfirmation() {
  const form = document.querySelector('[data-delete-user-form]');
  if (!form) return;

  const expectedUsername = form.dataset.expectedUsername || '';
  const confirmInput = form.querySelector('[data-confirm-username-input]');
  const submitBtn = form.querySelector('[data-delete-user-btn]');
  const policySelect = form.querySelector('[data-project-policy-select]');
  const reassignField = form.querySelector('[data-reassign-field]');

  function syncDeleteButton() {
    if (!confirmInput || !submitBtn) return;
    submitBtn.disabled = confirmInput.value.trim() !== expectedUsername;
  }

  function syncPolicyVisibility() {
    if (!policySelect || !reassignField) return;
    reassignField.hidden = policySelect.value !== 'reassign';
  }

  confirmInput?.addEventListener('input', syncDeleteButton);
  policySelect?.addEventListener('change', syncPolicyVisibility);

  syncDeleteButton();
  syncPolicyVisibility();
}

document.addEventListener('DOMContentLoaded', () => {
  initOneTimePasswordCopy();
  initSafeDeleteConfirmation();
});
