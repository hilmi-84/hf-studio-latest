export function initPanelSections() {
  const sections = document.querySelectorAll('[data-component="panel-section"]');

  for (const section of sections) {
    if (section.dataset.initialized === 'true') continue;
    section.dataset.initialized = 'true';

    const trigger = section.querySelector('[data-action="toggle-panel-section"]');
    if (!trigger) continue;

    trigger.addEventListener('click', () => {
      const collapsed = section.classList.toggle('is-collapsed');
      trigger.setAttribute('aria-expanded', String(!collapsed));
    });
  }
}
