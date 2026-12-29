export function initCheckboxes({ onChange } = {}) {
  const checkboxes = document.querySelectorAll('[data-component="checkbox"]');

  for (const root of checkboxes) {
    if (root.dataset.initialized === 'true') continue;
    root.dataset.initialized = 'true';

    const input = root.querySelector('input[type="checkbox"]');
    if (!input) continue;

    const syncAria = () => {
      input.setAttribute('aria-checked', String(input.checked));
    };

    input.addEventListener('change', () => {
      syncAria();
      if (typeof onChange === 'function') {
        onChange({
          input,
          checked: input.checked,
          propInput: input.dataset.propInput || '',
          action: input.dataset.action || '',
        });
      }
    });

    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        input.checked = !input.checked;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });

    syncAria();
  }
}
