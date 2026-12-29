import { computeDevMeasurements } from '/packages/editor-core/src/index.js';
import { getActivePage, getSelectedNodeIds } from '../core/state.js';
import { isDevModeActive } from '../core/modeController.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export const RESPONSIVE_VIEWPORT_PRESETS = Object.freeze({
  canvas: { id: 'canvas', label: 'Canvas (Actual)', width: null, height: null },
  desktop: { id: 'desktop', label: 'Desktop (1440×900)', width: 1440, height: 900 },
  tablet: { id: 'tablet', label: 'Tablet (768×1024)', width: 768, height: 1024 },
  mobile: { id: 'mobile', label: 'Mobile (375×812)', width: 375, height: 812 },
});

function createSvgNode(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Renders deterministic Dev Mode redline measurements cleanly onto an SVG overlay
 * without per-frame heavy geometry recalculation, plus optional non-mutating
 * responsive viewport guide frames.
 */
export function initDeveloperOverlay({ state, bus } = {}) {
  const viewportEl = document.querySelector('[data-component="canvas-viewport"]');
  const overlayEl = viewportEl?.querySelector('[data-dev-measurements-overlay]') || null;
  const guideEl = viewportEl?.querySelector('[data-dev-viewport-guide]') || null;
  const guideLabelEl = guideEl?.querySelector('[data-dev-viewport-guide-label]') || null;

  let cachedMeasurements = null;
  let activePresetId = 'canvas';
  let destroyed = false;

  function setHidden(el, shouldHide) {
    if (!el) return;
    if (shouldHide) {
      el.hidden = true;
      el.setAttribute('hidden', '');
    } else {
      el.hidden = false;
      el.removeAttribute('hidden');
    }
  }

  function recomputeCache() {
    if (!isDevModeActive(state) || !state?.engine) {
      cachedMeasurements = null;
      return;
    }
    const page = getActivePage(state);
    const ids = getSelectedNodeIds(state);
    if (!page || ids.length === 0) {
      cachedMeasurements = null;
      return;
    }
    cachedMeasurements = computeDevMeasurements(state.engine, page.id, ids);
  }

  function renderMeasurements() {
    if (destroyed || !overlayEl || !viewportEl) return;
    if (!isDevModeActive(state) || !cachedMeasurements?.hasSelection) {
      overlayEl.replaceChildren();
      setHidden(overlayEl, true);
      return;
    }

    const cam = state.canvasEngine?.getCamera?.() || { x: 0, y: 0, zoom: 1 };
    const vpWidth = Math.max(1, viewportEl.clientWidth || 1);
    const vpHeight = Math.max(1, viewportEl.clientHeight || 1);

    overlayEl.setAttribute('viewBox', `0 0 ${vpWidth} ${vpHeight}`);
    overlayEl.replaceChildren();

    const toScreen = (docX, docY) => ({
      x: (docX - cam.x) * cam.zoom,
      y: (docY - cam.y) * cam.zoom,
    });

    const frag = document.createDocumentFragment();
    for (const guide of cachedMeasurements.guides || []) {
      const p1 = toScreen(guide.x1, guide.y1);
      const p2 = toScreen(guide.x2, guide.y2);
      const spanPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      if (spanPx < 2) continue;

      const isSibling = guide.kind === 'sibling-gap';
      const line = createSvgNode('line', {
        x1: p1.x.toFixed(1),
        y1: p1.y.toFixed(1),
        x2: p2.x.toFixed(1),
        y2: p2.y.toFixed(1),
        class: `dev-measure-line ${isSibling ? 'is-sibling' : 'is-parent'}`,
      });
      frag.appendChild(line);

      if (spanPx >= 18) {
        const mid = toScreen(guide.labelX, guide.labelY);
        const textStr = `${guide.distance}px`;
        const pillW = Math.max(28, textStr.length * 6.4 + 10);
        const pillH = 16;

        const rect = createSvgNode('rect', {
          x: (mid.x - pillW / 2).toFixed(1),
          y: (mid.y - pillH / 2).toFixed(1),
          width: pillW.toFixed(1),
          height: pillH,
          rx: 4,
          class: `dev-measure-pill ${isSibling ? 'is-sibling' : 'is-parent'}`,
        });
        const label = createSvgNode('text', {
          x: mid.x.toFixed(1),
          y: (mid.y + 3.5).toFixed(1),
          'text-anchor': 'middle',
          class: 'dev-measure-label',
        });
        label.textContent = textStr;
        frag.appendChild(rect);
        frag.appendChild(label);
      }
    }

    if (frag.childNodes.length === 0) {
      setHidden(overlayEl, true);
      return;
    }

    overlayEl.appendChild(frag);
    setHidden(overlayEl, false);
  }

  function renderViewportGuide() {
    if (!guideEl || !viewportEl) return;
    const preset = RESPONSIVE_VIEWPORT_PRESETS[activePresetId];
    if (!isDevModeActive(state) || !preset || !preset.width) {
      setHidden(guideEl, true);
      return;
    }

    const cam = state.canvasEngine?.getCamera?.() || { zoom: 1 };
    const zoom = Math.max(0.1, Number(cam.zoom || 1));
    const cssWidth = Math.round(preset.width * zoom);
    const cssHeight = Math.round(preset.height * zoom);
    guideEl.style.width = `${cssWidth}px`;
    guideEl.style.height = `${cssHeight}px`;
    if (guideLabelEl) {
      guideLabelEl.textContent = `${preset.label} · Preview Guide`;
    }
    setHidden(guideEl, false);
  }

  function refreshAll({ recompute = true } = {}) {
    if (recompute) {
      recomputeCache();
    }
    renderMeasurements();
    renderViewportGuide();
  }

  const unsubs = [];
  if (bus) {
    unsubs.push(bus.on('dev:mode-changed', () => refreshAll({ recompute: true })));
    unsubs.push(bus.on('selection:changed', () => {
      refreshAll({ recompute: true });
      bus.emit('dev:measurements-updated', cachedMeasurements);
    }));
    unsubs.push(bus.on('page:changed', () => refreshAll({ recompute: true })));
    unsubs.push(bus.on('layer:updated', () => refreshAll({ recompute: true })));
    unsubs.push(bus.on('layer:structure-changed', () => refreshAll({ recompute: true })));
    unsubs.push(bus.on('history:applied', () => refreshAll({ recompute: true })));
    unsubs.push(bus.on('workspace:layout-changed', () => refreshAll({ recompute: false })));
  }

  let unsubCam = null;
  const attachCameraListener = () => {
    if (unsubCam || !state.canvasEngine?.camera?.onChange) return;
    unsubCam = state.canvasEngine.camera.onChange(() => {
      if (isDevModeActive(state)) {
        renderMeasurements();
        renderViewportGuide();
      }
    });
  };
  attachCameraListener();
  if (bus) {
    unsubs.push(bus.on('dev:mode-changed', attachCameraListener));
  }

  return {
    getMeasurements: () => cachedMeasurements,
    setViewportPreset(presetId) {
      activePresetId = RESPONSIVE_VIEWPORT_PRESETS[presetId] ? presetId : 'canvas';
      renderViewportGuide();
    },
    getViewportPreset: () => activePresetId,
    refresh: () => refreshAll({ recompute: true }),
    destroy() {
      destroyed = true;
      for (const unsub of unsubs) {
        if (typeof unsub === 'function') unsub();
      }
      if (typeof unsubCam === 'function') unsubCam();
    },
  };
}
