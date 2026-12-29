export function initTooltips({ bus } = {}) {
  const tooltipEl = document.querySelector('[data-component="tooltip"]');
  if (!tooltipEl || tooltipEl.dataset.initialized === 'true') return;
  tooltipEl.dataset.initialized = 'true';

  const labelEl = tooltipEl.querySelector('[data-tooltip-label]');
  const shortcutEl = tooltipEl.querySelector('[data-tooltip-shortcut]');
  let activeTarget = null;
  let showTimer = null;

  function hideTooltip() {
    if (showTimer) {
      clearTimeout(showTimer);
      showTimer = null;
    }
    activeTarget = null;
    tooltipEl.hidden = true;
  }

  function positionTooltip(target) {
    const rect = target.getBoundingClientRect();
    const placement = target.dataset.tooltipPlacement || 'bottom';
    tooltipEl.hidden = false;

    const tipRect = tooltipEl.getBoundingClientRect();
    let top = rect.bottom + 8;
    let left = rect.left + rect.width / 2 - tipRect.width / 2;

    if (placement === 'right') {
      top = rect.top + rect.height / 2 - tipRect.height / 2;
      left = rect.right + 10;
    } else if (placement === 'top') {
      top = rect.top - tipRect.height - 8;
    }

    const clampedLeft = Math.max(8, Math.min(window.innerWidth - tipRect.width - 8, left));
    const clampedTop = Math.max(8, Math.min(window.innerHeight - tipRect.height - 8, top));
    tooltipEl.style.left = `${clampedLeft}px`;
    tooltipEl.style.top = `${clampedTop}px`;
  }

  function scheduleTooltip(target, delay = 240) {
    if (!target || target === activeTarget) return;
    hideTooltip();
    activeTarget = target;

    showTimer = setTimeout(() => {
      if (!activeTarget) return;
      if (labelEl) labelEl.textContent = activeTarget.dataset.tooltip || '';
      const shortcut = activeTarget.dataset.shortcut || '';
      if (shortcutEl) {
        shortcutEl.textContent = shortcut;
        shortcutEl.hidden = !shortcut;
      }
      positionTooltip(activeTarget);
    }, delay);
  }

  document.addEventListener('mouseover', (event) => {
    const target = event.target.closest('[data-tooltip]');
    if (target) scheduleTooltip(target, 240);
  });

  document.addEventListener('mouseout', (event) => {
    if (!activeTarget) return;
    if (!activeTarget.contains(event.relatedTarget)) {
      hideTooltip();
    }
  });

  document.addEventListener('focusin', (event) => {
    const target = event.target.closest('[data-tooltip]');
    if (target) scheduleTooltip(target, 320);
  });

  document.addEventListener('focusout', hideTooltip);
  document.addEventListener('mousedown', hideTooltip);
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hideTooltip();
  });

  bus?.on('tooltip:refresh', ({ target } = {}) => {
    if (!target || target !== activeTarget || tooltipEl.hidden) return;
    if (labelEl) labelEl.textContent = target.dataset.tooltip || '';
    const shortcut = target.dataset.shortcut || '';
    if (shortcutEl) {
      shortcutEl.textContent = shortcut;
      shortcutEl.hidden = !shortcut;
    }
    positionTooltip(target);
  });
}
