/**
 * HF Studio — Public Landing Page Interactions
 * Loaded exclusively on GET /. Progressive enhancement only.
 */

function prefersReducedMotion() {
  return Boolean(
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
}

function initMobileMenu() {
  const toggle = document.querySelector('[data-lp-menu-toggle]');
  const drawer = document.querySelector('[data-lp-mobile-drawer]');
  if (!toggle || !drawer) return;

  const setOpen = (isOpen, { restoreFocus = false } = {}) => {
    toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    toggle.setAttribute('aria-label', isOpen ? 'Close navigation menu' : 'Open navigation menu');
    drawer.hidden = !isOpen;
    if (!isOpen && restoreFocus) {
      toggle.focus();
    }
  };

  toggle.addEventListener('click', () => {
    const isExpanded = toggle.getAttribute('aria-expanded') === 'true';
    setOpen(!isExpanded);
  });

  drawer.addEventListener('click', (event) => {
    const link = event.target.closest('a');
    if (link) {
      setOpen(false);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
      setOpen(false, { restoreFocus: true });
    }
  });

  document.addEventListener('click', (event) => {
    if (toggle.getAttribute('aria-expanded') !== 'true') return;
    if (!drawer.contains(event.target) && !toggle.contains(event.target)) {
      setOpen(false);
    }
  });

  window.addEventListener('resize', () => {
    if (window.innerWidth > 768 && toggle.getAttribute('aria-expanded') === 'true') {
      setOpen(false);
    }
  });
}

function initShowcaseTabs() {
  const tabList = document.querySelector('[data-lp-showcase-tabs]');
  if (!tabList) return;

  const tabs = Array.from(tabList.querySelectorAll('[role="tab"]'));
  const panels = Array.from(document.querySelectorAll('[data-lp-showcase-panel]'));
  if (tabs.length === 0 || panels.length === 0) return;

  const activate = (nextTab, { focus = false } = {}) => {
    const targetId = nextTab.getAttribute('aria-controls');
    for (const tab of tabs) {
      const selected = tab === nextTab;
      tab.setAttribute('aria-selected', selected ? 'true' : 'false');
      tab.setAttribute('tabindex', selected ? '0' : '-1');
    }
    for (const panel of panels) {
      panel.hidden = panel.id !== targetId;
    }
    if (focus) {
      nextTab.focus();
    }
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activate(tab));

    tab.addEventListener('keydown', (event) => {
      let nextIndex = -1;
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = tabs.length - 1;

      if (nextIndex >= 0) {
        event.preventDefault();
        activate(tabs[nextIndex], { focus: true });
      }
    });
  });
}

function initSmoothAnchors() {
  const anchorLinks = document.querySelectorAll('.lp-page a[href^="#"]');
  anchorLinks.forEach((link) => {
    link.addEventListener('click', (event) => {
      const href = link.getAttribute('href');
      if (!href || href === '#') return;
      const target = document.getElementById(href.slice(1));
      if (!target) return;

      event.preventDefault();
      target.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'start',
      });
      if (typeof history.replaceState === 'function') {
        history.replaceState(null, '', href);
      }
    });
  });
}

function boot() {
  initMobileMenu();
  initShowcaseTabs();
  initSmoothAnchors();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
