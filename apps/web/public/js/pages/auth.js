function initPasswordToggles() {
  const buttons = document.querySelectorAll('[data-toggle-password]');
  for (const btn of buttons) {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.togglePassword;
      const input = targetId ? document.getElementById(targetId) : null;
      if (!input) return;
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.textContent = showing ? 'Show' : 'Hide';
      btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
    });
  }
}

function initSingleSubmitForms() {
  const forms = document.querySelectorAll('[data-auth-form]');
  for (const form of forms) {
    form.addEventListener('submit', () => {
      const submitBtn = form.querySelector('[data-submit-btn]');
      if (submitBtn) {
        submitBtn.disabled = true;
      }
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  initPasswordToggles();
  initSingleSubmitForms();
});
