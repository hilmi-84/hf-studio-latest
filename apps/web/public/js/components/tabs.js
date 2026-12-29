export function initTabs({ bus, onTabChange } = {}) {
  const tabGroups = document.querySelectorAll('[data-component="tabs"]');

  function activateTab(tabList, tabBtn, { focus = false } = {}) {
    const group = tabList.dataset.tabGroup;
    const targetId = tabBtn.dataset.tabTarget;
    if (!group || !targetId) return;

    const tabs = Array.from(tabList.querySelectorAll('[role="tab"]'));
    for (const btn of tabs) {
      const active = btn === tabBtn;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
      btn.tabIndex = active ? 0 : -1;
    }

    const panelAttr = `data-${group}-panel`;
    const panels = document.querySelectorAll(`[${panelAttr}]`);
    for (const panel of panels) {
      const key = panel.getAttribute(panelAttr);
      panel.hidden = key !== targetId;
    }

    if (focus) {
      tabBtn.focus();
    }

    if (typeof onTabChange === 'function') {
      onTabChange({ group, tabId: targetId });
    }
    if (bus) {
      bus.emit('tabs:changed', { group, tabId: targetId });
    }
  }

  for (const tabList of tabGroups) {
    if (tabList.dataset.initialized === 'true') continue;
    tabList.dataset.initialized = 'true';

    const tabs = Array.from(tabList.querySelectorAll('[role="tab"]'));
    if (tabs.length === 0) continue;

    for (const btn of tabs) {
      btn.addEventListener('click', () => activateTab(tabList, btn));
    }

    tabList.addEventListener('keydown', (event) => {
      const idx = tabs.indexOf(document.activeElement);
      if (idx === -1) return;

      const isVertical = tabList.getAttribute('aria-orientation') === 'vertical';
      const nextKey = isVertical ? 'ArrowDown' : 'ArrowRight';
      const prevKey = isVertical ? 'ArrowUp' : 'ArrowLeft';

      let nextIdx = -1;
      if (event.key === nextKey) {
        nextIdx = (idx + 1) % tabs.length;
      } else if (event.key === prevKey) {
        nextIdx = (idx - 1 + tabs.length) % tabs.length;
      } else if (event.key === 'Home') {
        nextIdx = 0;
      } else if (event.key === 'End') {
        nextIdx = tabs.length - 1;
      }

      if (nextIdx !== -1) {
        event.preventDefault();
        activateTab(tabList, tabs[nextIdx], { focus: true });
      }
    });
  }

  return {
    setActiveTab(group, tabId) {
      const tabList = document.querySelector(`[data-component="tabs"][data-tab-group="${group}"]`);
      if (!tabList) return;
      const target = tabList.querySelector(`[data-tab-target="${tabId}"]`);
      if (target) activateTab(tabList, target);
    },
  };
}
