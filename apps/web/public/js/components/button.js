export function initButtons() {
  const buttons = document.querySelectorAll('.hf-fig-btn, .icon-btn, .rail-tool-btn, .bottom-tool-btn');

  for (const btn of buttons) {
    if (btn.dataset.initialized === 'true') continue;
    btn.dataset.initialized = 'true';

    if (btn.classList.contains('is-disabled') && !btn.disabled) {
      btn.disabled = true;
      btn.setAttribute('aria-disabled', 'true');
    }

    btn.addEventListener('pointerdown', () => {
      if (!btn.disabled) btn.classList.add('is-pressed');
    });

    const clearPress = () => btn.classList.remove('is-pressed');
    btn.addEventListener('pointerup', clearPress);
    btn.addEventListener('pointerleave', clearPress);
    btn.addEventListener('blur', clearPress);
  }
}
